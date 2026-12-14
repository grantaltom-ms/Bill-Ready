import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import type { Contractor, InvoiceWithDetails } from "@/lib/types";
import { memoryStore, resetMemoryStore } from "@/lib/db/memory";
import { handleStripeEvent } from "@/lib/webhook";

/**
 * Customers pay online by bank transfer (ACH) only. A transfer starts when the customer finishes
 * Stripe's page ("unpaid"), then clears or fails days later. These tests walk that life cycle
 * through the real webhook handler with Stripe's event shapes (no network).
 */

const calls = vi.hoisted(() => ({ checkout: vi.fn() }));
vi.mock("stripe", () => ({
  default: class FakeStripe {
    checkout = { sessions: { create: calls.checkout } };
  },
}));

async function seedInvoice(total = 1250) {
  const c = await memoryStore.createContractor(`u_${Math.random()}`, { business_name: "Test Co" });
  const cust = await memoryStore.createCustomer(c.id, { display_name: "Bob" });
  const inv = await memoryStore.createInvoice(c.id, {
    customer_id: cust.id, issue_date: "2026-12-14", due_date: "2027-01-13", tax_rate: 0,
    lines: [{ description: "Job", quantity: 1, rate: total, taxable: false }],
  });
  await memoryStore.setInvoiceStatus(c.id, inv.id, "sent");
  return { c, inv };
}

type Kind = "checkout.session.completed" | "checkout.session.async_payment_succeeded" | "checkout.session.async_payment_failed";
let n = 0;
function evt(type: Kind, invoiceId: string, cents: number, pi: string): Stripe.Event {
  n += 1;
  return {
    id: `evt_${n}`,
    type,
    data: {
      object: {
        id: `cs_${pi}`,
        payment_status: type === "checkout.session.async_payment_succeeded" ? "paid" : "unpaid",
        payment_method_types: ["us_bank_account"],
        amount_total: cents,
        payment_intent: pi,
        metadata: { invoice_id: invoiceId },
      },
    },
  } as unknown as Stripe.Event;
}
const started = (id: string, cents: number, pi: string) => evt("checkout.session.completed", id, cents, pi);
const cleared = (id: string, cents: number, pi: string) => evt("checkout.session.async_payment_succeeded", id, cents, pi);
const bounced = (id: string, cents: number, pi: string) => evt("checkout.session.async_payment_failed", id, cents, pi);

describe("bank transfer life cycle (webhook)", () => {
  beforeEach(() => resetMemoryStore());

  it("pending → paid: a started transfer shows pending, then becomes an ACH payment when it clears", async () => {
    const { c, inv } = await seedInvoice();
    await handleStripeEvent(started(inv.id, 125000, "pi_a"), memoryStore);
    let now = await memoryStore.getInvoice(c.id, inv.id);
    expect(now!.status).toBe("sent");
    expect(now!.amount_paid).toBe(0);
    expect(now!.bank_payment_status).toBe("processing");
    expect(now!.bank_payment_amount).toBe(1250);

    const r = await handleStripeEvent(cleared(inv.id, 125000, "pi_a"), memoryStore);
    expect(r).toEqual({ handled: true, note: "payment recorded" });
    now = await memoryStore.getInvoice(c.id, inv.id);
    expect(now!.status).toBe("paid");
    expect(now!.amount_paid).toBe(1250);
    expect(now!.bank_payment_status).toBeNull();
    expect(now!.payments).toHaveLength(1);
    expect(now!.payments[0]).toMatchObject({ method: "ach", stripe_payment_intent_id: "pi_a", note: "Paid online by bank transfer" });
  });

  it("pending → failed: nothing is paid, the invoice says it failed, and a retry can then clear", async () => {
    const { c, inv } = await seedInvoice();
    await handleStripeEvent(started(inv.id, 125000, "pi_bad"), memoryStore);
    const r = await handleStripeEvent(bounced(inv.id, 125000, "pi_bad"), memoryStore);
    expect(r).toEqual({ handled: true, note: "bank transfer failed" });
    let now = await memoryStore.getInvoice(c.id, inv.id);
    expect(now!.status).toBe("sent");
    expect(now!.amount_paid).toBe(0);
    expect(now!.payments).toHaveLength(0);
    expect(now!.bank_payment_status).toBe("failed");
    expect(now!.bank_payment_note).toMatch(/didn't go through/);

    // The customer tries again with another account.
    await handleStripeEvent(started(inv.id, 125000, "pi_good"), memoryStore);
    expect((await memoryStore.getInvoice(c.id, inv.id))!.bank_payment_status).toBe("processing");
    await handleStripeEvent(cleared(inv.id, 125000, "pi_good"), memoryStore);
    now = await memoryStore.getInvoice(c.id, inv.id);
    expect(now!.status).toBe("paid");
    expect(now!.payments.map((p) => p.stripe_payment_intent_id)).toEqual(["pi_good"]);
    expect(now!.bank_payment_status).toBeNull();
  });

  it("out of order: a 'started' event arriving after the transfer cleared doesn't put it back to pending", async () => {
    const { c, inv } = await seedInvoice();
    await handleStripeEvent(cleared(inv.id, 125000, "pi_x"), memoryStore);
    const r = await handleStripeEvent(started(inv.id, 125000, "pi_x"), memoryStore);
    expect(r.handled).toBe(false);
    const late = await handleStripeEvent(bounced(inv.id, 125000, "pi_x"), memoryStore);
    expect(late.handled).toBe(false);
    const now = await memoryStore.getInvoice(c.id, inv.id);
    expect(now!.status).toBe("paid");
    expect(now!.bank_payment_status).toBeNull();
  });

  it("Stripe retrying the 'cleared' event never pays twice", async () => {
    const { c, inv } = await seedInvoice();
    await handleStripeEvent(started(inv.id, 125000, "pi_r"), memoryStore);
    const e = cleared(inv.id, 125000, "pi_r");
    await handleStripeEvent(e, memoryStore);
    expect(await handleStripeEvent(e, memoryStore)).toEqual({ handled: false, note: "duplicate event" });
    await handleStripeEvent(cleared(inv.id, 125000, "pi_r"), memoryStore); // same transfer, new event id
    const now = await memoryStore.getInvoice(c.id, inv.id);
    expect(now!.payments).toHaveLength(1);
    expect(now!.amount_paid).toBe(1250);
  });

  it("repeated use: ten invoices, each paid by its own transfer, some failing first, stay separate", async () => {
    const seeded: Awaited<ReturnType<typeof seedInvoice>>[] = [];
    for (let i = 0; i < 10; i++) seeded.push(await seedInvoice(100 + i));
    for (const [i, { inv }] of seeded.entries()) {
      const cents = (100 + i) * 100;
      if (i % 3 === 0) {
        await handleStripeEvent(started(inv.id, cents, `pi_f${i}`), memoryStore);
        await handleStripeEvent(bounced(inv.id, cents, `pi_f${i}`), memoryStore);
      }
      await handleStripeEvent(started(inv.id, cents, `pi_${i}`), memoryStore);
    }
    // Every invoice is pending; none is paid yet.
    for (const { c, inv } of seeded) {
      const now = await memoryStore.getInvoice(c.id, inv.id);
      expect(now!.bank_payment_status).toBe("processing");
      expect(now!.amount_paid).toBe(0);
    }
    // Clear them in reverse order.
    for (const [i, { inv }] of [...seeded.entries()].reverse()) {
      await handleStripeEvent(cleared(inv.id, (100 + i) * 100, `pi_${i}`), memoryStore);
    }
    for (const [i, { c, inv }] of seeded.entries()) {
      const now = await memoryStore.getInvoice(c.id, inv.id);
      expect(now!.status).toBe("paid");
      expect(now!.amount_paid).toBe(100 + i);
      expect(now!.payments).toHaveLength(1);
      expect(now!.bank_payment_status).toBeNull();
    }
  });
});

describe("Checkout session (bank transfer only)", () => {
  beforeEach(() => {
    vi.resetModules(); // re-read the mode flags with the env below
    vi.stubEnv("BILLREADY_TEST_MODE", "0");
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_dummy");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.com");
    calls.checkout.mockReset().mockResolvedValue({ id: "cs_live_1", url: "https://checkout.stripe.com/c/pay/cs_live_1" });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("offers US bank account (ACH) only, with instant bank sign-in, and no card", async () => {
    const { createInvoiceCheckout, BANK_TRANSFER_CHECKOUT } = await import("@/lib/stripe");
    const inv = {
      id: "11111111-2222-3333-4444-555555555555", contractor_id: "k1", invoice_number: 1007, total: 1250, amount_paid: 250,
      public_token: "tok", customer: { display_name: "Bob", email: "bob@example.com" },
      contractor: { business_name: "Test Co", stripe_account_id: "acct_1", stripe_onboarded: true, platform_fee_bps: 100 },
    } as unknown as InvoiceWithDetails & { contractor: Contractor };
    const out = await createInvoiceCheckout(inv);
    expect(out).toEqual({ sessionId: "cs_live_1", url: "https://checkout.stripe.com/c/pay/cs_live_1" });

    const params = calls.checkout.mock.calls[0][0] as Stripe.Checkout.SessionCreateParams;
    expect(params.allowed_payment_method_types).toEqual(["us_bank_account"]);
    expect(JSON.stringify(params)).not.toContain("card");
    expect(params.payment_method_options?.us_bank_account?.verification_method).toBe("instant");
    expect(params).toMatchObject(BANK_TRANSFER_CHECKOUT);
    // Balance due only; the platform fee code is unchanged (1% here).
    expect(params.line_items?.[0].price_data?.unit_amount).toBe(100000);
    expect(params.payment_intent_data?.application_fee_amount).toBe(1000);
    expect(params.payment_intent_data?.transfer_data?.destination).toBe("acct_1");
    expect(params.metadata).toEqual({ invoice_id: inv.id, contractor_id: "k1" });
  });
});
