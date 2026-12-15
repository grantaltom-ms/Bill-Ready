import { beforeEach, describe, expect, it } from "vitest";
import type Stripe from "stripe";
import { memoryStore, resetMemoryStore } from "@/lib/db/memory";
import { sentEmails } from "@/lib/email";
import { cleanReminderDays, nextReminderDate, reminderDue, todaySeattle } from "@/lib/reminders";
import { runReminders } from "@/lib/reminder-job";
import { handleStripeEvent } from "@/lib/webhook";
import { noteCustomerView } from "@/lib/views";

const contractorOn = { reminders_enabled: true, reminder_days: [0, 3, 7, 14] };
const baseInv = {
  status: "sent" as const,
  due_date: "2026-11-13",
  sent_at: "2026-10-14T18:00:00Z",
  total: 500,
  amount_paid: 0,
  bank_payment_status: null,
  reminders_paused: false,
  customer: { email: "bob@example.com" },
};

describe("reminderDue (which reminder goes out today)", () => {
  it("sends nothing before the first step", () => {
    expect(reminderDue(baseInv, contractorOn, [], "2026-11-12")).toEqual({ skip: "not_yet" });
  });

  it("sends the due-today reminder on the due date", () => {
    expect(reminderDue(baseInv, contractorOn, [], "2026-11-13")).toEqual({ step: 0 });
  });

  it("sends only the latest step that has come due, not every missed one", () => {
    expect(reminderDue(baseInv, contractorOn, [], "2026-11-30")).toEqual({ step: 14 });
  });

  it("never sends the same step twice, nor an earlier step after a later one", () => {
    expect(reminderDue(baseInv, contractorOn, [0], "2026-11-14")).toEqual({ skip: "already_sent" });
    expect(reminderDue(baseInv, contractorOn, [14], "2026-11-30")).toEqual({ skip: "already_sent" });
    expect(reminderDue(baseInv, contractorOn, [0], "2026-11-16")).toEqual({ step: 3 });
  });

  it("stops once the invoice is paid, voided, paused, or a bank transfer is on its way", () => {
    expect(reminderDue({ ...baseInv, status: "paid" }, contractorOn, [], "2026-11-20")).toEqual({ skip: "not_sent" });
    expect(reminderDue({ ...baseInv, status: "void" }, contractorOn, [], "2026-11-20")).toEqual({ skip: "not_sent" });
    expect(reminderDue({ ...baseInv, amount_paid: 500 }, contractorOn, [], "2026-11-20")).toEqual({ skip: "nothing_due" });
    expect(reminderDue({ ...baseInv, reminders_paused: true }, contractorOn, [], "2026-11-20")).toEqual({ skip: "paused" });
    expect(reminderDue({ ...baseInv, bank_payment_status: "processing" }, contractorOn, [], "2026-11-20")).toEqual({
      skip: "transfer_pending",
    });
  });

  it("does nothing when the business has reminders off or the customer has no email", () => {
    expect(reminderDue(baseInv, { ...contractorOn, reminders_enabled: false }, [], "2026-11-20")).toEqual({ skip: "reminders_off" });
    expect(reminderDue({ ...baseInv, customer: { email: null } }, contractorOn, [], "2026-11-20")).toEqual({ skip: "no_email" });
  });

  it("never reminds on or before the day the invoice went out", () => {
    // Sent on the due date itself: no "due today" reminder that same day.
    const sameDay = { ...baseInv, sent_at: "2026-11-13T20:00:00Z" };
    expect(reminderDue(sameDay, contractorOn, [], "2026-11-13")).toEqual({ skip: "not_yet" });
    expect(reminderDue(sameDay, contractorOn, [], "2026-11-16")).toEqual({ step: 3 });
  });

  it("handles a 'before it's due' step", () => {
    const early = { ...contractorOn, reminder_days: [-3, 0] };
    expect(reminderDue(baseInv, early, [], "2026-11-10")).toEqual({ step: -3 });
  });

  it("cleans the schedule and finds the next date", () => {
    expect(cleanReminderDays([7, 0, 7, 99, -3])).toEqual([-3, 0, 7]);
    expect(nextReminderDate(baseInv, contractorOn, [], "2026-11-01")).toBe("2026-11-13");
    expect(nextReminderDate(baseInv, contractorOn, [0, 3], "2026-11-17")).toBe("2026-11-20");
    expect(nextReminderDate(baseInv, contractorOn, [14], "2026-11-30")).toBeNull();
  });

  it("uses Seattle's date, not UTC", () => {
    // 6:30 AM UTC on Dec 2 is still Dec 1 in Seattle.
    expect(todaySeattle(new Date("2026-12-02T06:30:00Z"))).toBe("2026-12-01");
  });
});

async function seed(opts: { email?: string | null; on?: boolean } = {}) {
  const c = await memoryStore.createContractor(`u_${Math.random()}`, { business_name: "Test Co", email: "owner@example.com" });
  await memoryStore.updateContractor(c.id, { reminders_enabled: opts.on ?? true, reminder_days: [0, 3, 7, 14] });
  const cust = await memoryStore.createCustomer(c.id, {
    display_name: "Bob",
    email: opts.email === undefined ? "bob@example.com" : opts.email,
  });
  const inv = await memoryStore.createInvoice(c.id, {
    customer_id: cust.id, issue_date: "2026-10-14", due_date: "2026-11-13", tax_rate: 0,
    lines: [{ description: "Job", quantity: 1, rate: 500, taxable: false }],
  });
  await memoryStore.setInvoiceStatus(c.id, inv.id, "sent", { sent_at: "2026-10-14T18:00:00Z" });
  return { c, inv };
}

const reminders = () => sentEmails().filter((e) => e.kind === "reminder");

describe("daily reminder job, run day after day", () => {
  beforeEach(() => {
    resetMemoryStore();
    sentEmails().length = 0;
  });

  it("sends each step once over a month of daily runs, and runs twice a day without duplicates", async () => {
    const { c, inv } = await seed();
    const sentOn: string[] = [];
    for (let d = 1; d <= 45; d++) {
      const today = new Date(Date.UTC(2026, 10, d)).toISOString().slice(0, 10); // Nov 1 .. Dec 15
      const before = reminders().length;
      await runReminders(memoryStore, today);
      await runReminders(memoryStore, today); // a second run the same day sends nothing new
      if (reminders().length > before) sentOn.push(today);
    }
    expect(sentOn).toEqual(["2026-11-13", "2026-11-16", "2026-11-20", "2026-11-27"]);
    expect(reminders()).toHaveLength(4);
    expect(reminders().every((e) => e.to === "bob@example.com")).toBe(true);
    expect(reminders()[0].subject).toContain("is due today");
    expect(reminders()[1].subject).toContain("was due 11/13/2026");
    const events = await memoryStore.listInvoiceEvents(c.id, inv.id);
    expect(events.filter((e) => e.kind === "reminder").map((e) => e.step).sort((a, b) => a! - b!)).toEqual([0, 3, 7, 14]);
  });

  it("stops reminding once the invoice is paid", async () => {
    const { c, inv } = await seed();
    await runReminders(memoryStore, "2026-11-13");
    expect(reminders()).toHaveLength(1);
    await memoryStore.addPayment(c.id, inv.id, { amount: 500, method: "check" });
    for (const day of ["2026-11-16", "2026-11-20", "2026-11-27", "2026-12-10"]) await runReminders(memoryStore, day);
    expect(reminders()).toHaveLength(1);
  });

  it("skips paused invoices, businesses with reminders off, and customers without email", async () => {
    const a = await seed();
    await memoryStore.setRemindersPaused(a.c.id, a.inv.id, true);
    await seed({ on: false });
    await seed({ email: null });
    const run = await runReminders(memoryStore, "2026-11-20");
    expect(run.sent).toHaveLength(0);
    expect(reminders()).toHaveLength(0);
    // Turning the invoice back on sends only the latest due step.
    await memoryStore.setRemindersPaused(a.c.id, a.inv.id, false);
    const run2 = await runReminders(memoryStore, "2026-11-20");
    expect(run2.sent).toEqual([{ invoiceId: a.inv.id, step: 7 }]);
  });

  it("tries again the next day when an email fails to send", async () => {
    await seed();
    const original = globalThis.__billreadySentEmails;
    // Make the next delivery throw, as a mail outage would.
    globalThis.__billreadySentEmails = {
      push() {
        throw new Error("mail down");
      },
    } as unknown as typeof original;
    const run = await runReminders(memoryStore, "2026-11-13");
    expect(run.failed).toHaveLength(1);
    globalThis.__billreadySentEmails = [];
    const run2 = await runReminders(memoryStore, "2026-11-14");
    expect(run2.sent).toEqual([{ invoiceId: expect.any(String), step: 0 }]);
    expect(reminders()).toHaveLength(1);
  });
});

function started(invoiceId: string, cents: number, pi: string): Stripe.Event {
  return {
    id: `evt_s_${pi}`, type: "checkout.session.completed",
    data: { object: { id: "cs_1", payment_status: "unpaid", amount_total: cents, payment_intent: pi, metadata: { invoice_id: invoiceId } } },
  } as unknown as Stripe.Event;
}
function cleared(invoiceId: string, cents: number, pi: string): Stripe.Event {
  return {
    id: `evt_c_${pi}`, type: "checkout.session.async_payment_succeeded",
    data: { object: { id: "cs_1", payment_status: "paid", amount_total: cents, payment_intent: pi, metadata: { invoice_id: invoiceId } } },
  } as unknown as Stripe.Event;
}
function failed(invoiceId: string, cents: number, pi: string): Stripe.Event {
  return {
    id: `evt_f_${pi}`, type: "checkout.session.async_payment_failed",
    data: { object: { id: "cs_1", payment_status: "unpaid", amount_total: cents, payment_intent: pi, metadata: { invoice_id: invoiceId } } },
  } as unknown as Stripe.Event;
}

const alerts = () => sentEmails().filter((e) => e.kind === "alert");

describe("invoice activity and alerts", () => {
  beforeEach(() => {
    resetMemoryStore();
    sentEmails().length = 0;
  });

  it("logs opened, started and paid, emails the contractor each time, and only once per step", async () => {
    const { c, inv } = await seed();
    const full = (await memoryStore.getInvoiceAdmin(inv.id))!;
    await noteCustomerView(memoryStore, full, { userAgent: "Mozilla/5.0 (iPhone)", ownerPreview: false });
    await noteCustomerView(memoryStore, full, { userAgent: "Mozilla/5.0 (iPhone)", ownerPreview: false });
    await handleStripeEvent(started(inv.id, 50000, "pi_1"), memoryStore);
    await handleStripeEvent(cleared(inv.id, 50000, "pi_1"), memoryStore);
    await handleStripeEvent(cleared(inv.id, 50000, "pi_1"), memoryStore); // Stripe retry
    const kinds = (await memoryStore.listInvoiceEvents(c.id, inv.id)).map((e) => e.kind).reverse();
    expect(kinds).toEqual(["viewed", "payment_started", "payment_received"]);
    expect(alerts().map((a) => a.to)).toEqual(["owner@example.com", "owner@example.com", "owner@example.com"]);
    expect(alerts()[2].subject).toContain("Money arrived");
    const after = (await memoryStore.getInvoiceAdmin(inv.id))!;
    expect(after.first_viewed_at).not.toBeNull();
  });

  it("logs a bounced bank payment and alerts the contractor", async () => {
    const { c, inv } = await seed();
    await handleStripeEvent(started(inv.id, 50000, "pi_2"), memoryStore);
    await handleStripeEvent(failed(inv.id, 50000, "pi_2"), memoryStore);
    const kinds = (await memoryStore.listInvoiceEvents(c.id, inv.id)).map((e) => e.kind);
    expect(kinds[0]).toBe("payment_failed");
    expect(alerts().at(-1)!.subject.toLowerCase()).toContain("bounced");
  });

  it("ignores the contractor's own look and link scanners", async () => {
    const { c, inv } = await seed();
    const full = (await memoryStore.getInvoiceAdmin(inv.id))!;
    await noteCustomerView(memoryStore, full, { userAgent: "Mozilla/5.0", ownerPreview: true });
    await noteCustomerView(memoryStore, full, { userAgent: "Mozilla/5.0 (compatible; Proofpoint URL Defense)", ownerPreview: false });
    await noteCustomerView(memoryStore, full, { userAgent: "", ownerPreview: false });
    expect(await memoryStore.listInvoiceEvents(c.id, inv.id)).toHaveLength(0);
    expect(alerts()).toHaveLength(0);
  });

  it("writes Spanish alerts for a Spanish-speaking contractor, and none when alerts are off", async () => {
    const { c, inv } = await seed();
    await memoryStore.updateContractor(c.id, { locale: "es" });
    await handleStripeEvent(started(inv.id, 50000, "pi_3"), memoryStore);
    expect(alerts().at(-1)!.subject).toContain("empezó a pagar");
    await memoryStore.updateContractor(c.id, { alert_emails: false });
    await handleStripeEvent(cleared(inv.id, 50000, "pi_3"), memoryStore);
    expect(alerts()).toHaveLength(1);
  });
});
