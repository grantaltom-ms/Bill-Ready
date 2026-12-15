import { addDaysISO } from "@/lib/money";
import type { Contractor, Customer, Invoice } from "@/lib/types";

/** The reminder times a contractor can pick, in days from the due date. */
export const REMINDER_STEP_OPTIONS = [-3, 0, 3, 7, 14, 30] as const;
export const DEFAULT_REMINDER_DAYS = [0, 3, 7, 14];

/** Today's date in Seattle (the business day the contractor and their customers live in). */
export function todaySeattle(at: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(at);
}

/** The calendar date (Seattle) of a timestamp. */
export function dateSeattle(iso: string): string {
  return todaySeattle(new Date(iso));
}

export function cleanReminderDays(days: number[]): number[] {
  const allowed = new Set<number>(REMINDER_STEP_OPTIONS);
  return [...new Set(days.filter((d) => allowed.has(d)))].sort((a, b) => a - b);
}

export type ReminderSkip =
  | "reminders_off"
  | "paused"
  | "not_sent"
  | "nothing_due"
  | "no_email"
  | "transfer_pending"
  | "not_yet"
  | "already_sent";

/**
 * Which reminder (if any) should go out today for one invoice. Returns the step, in days from the
 * due date, or the reason none goes out.
 *
 * - Only invoices that went out (status "sent", not paid or void), with money still owed, a
 *   customer email, and no bank transfer on its way.
 * - Only the latest step that has come due. If the contractor turns reminders on for an invoice
 *   that is already three weeks late, the customer gets one reminder, not four.
 * - Never a step on or before the day the invoice was sent (no reminder the day it goes out).
 * - Never a step already sent, nor an earlier step once a later one has gone out.
 */
export function reminderDue(
  inv: Pick<Invoice, "status" | "due_date" | "sent_at" | "total" | "amount_paid" | "bank_payment_status" | "reminders_paused"> & {
    customer: Pick<Customer, "email">;
  },
  contractor: Pick<Contractor, "reminders_enabled" | "reminder_days">,
  sentSteps: number[],
  today: string,
): { step: number } | { skip: ReminderSkip } {
  if (!contractor.reminders_enabled) return { skip: "reminders_off" };
  if (inv.reminders_paused) return { skip: "paused" };
  if (inv.status !== "sent" || !inv.sent_at) return { skip: "not_sent" };
  if (inv.total - inv.amount_paid <= 0.004) return { skip: "nothing_due" };
  if (!inv.customer.email) return { skip: "no_email" };
  if (inv.bank_payment_status === "processing") return { skip: "transfer_pending" };
  const sentDay = dateSeattle(inv.sent_at);
  const dueSteps = cleanReminderDays(contractor.reminder_days).filter((d) => {
    const day = addDaysISO(inv.due_date, d);
    return day <= today && day > sentDay;
  });
  if (!dueSteps.length) return { skip: "not_yet" };
  const step = dueSteps[dueSteps.length - 1];
  if (sentSteps.some((s) => s >= step)) return { skip: "already_sent" };
  return { step };
}

/** The next date a reminder would go out for this invoice, if any (for the invoice page). */
export function nextReminderDate(
  inv: Pick<Invoice, "due_date" | "sent_at">,
  contractor: Pick<Contractor, "reminder_days">,
  sentSteps: number[],
  today: string,
): string | null {
  const sentDay = inv.sent_at ? dateSeattle(inv.sent_at) : today;
  const lastSent = sentSteps.length ? Math.max(...sentSteps) : -Infinity;
  for (const d of cleanReminderDays(contractor.reminder_days)) {
    if (d <= lastSent) continue;
    const day = addDaysISO(inv.due_date, d);
    if (day > sentDay && day >= today) return day;
  }
  return null;
}
