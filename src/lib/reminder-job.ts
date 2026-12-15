import type { Store } from "@/lib/db";
import { sendReminderEmail } from "@/lib/email";
import { reminderDue, type ReminderSkip } from "@/lib/reminders";
import { appUrl } from "@/lib/stripe";

export interface ReminderRun {
  today: string;
  sent: { invoiceId: string; step: number }[];
  failed: { invoiceId: string; step: number; error: string }[];
  skipped: Partial<Record<ReminderSkip, number>>;
}

/**
 * The daily reminder job. For every sent invoice of a business with reminders on, send at most
 * one reminder (the latest step that has come due), claiming it first so it can never go out twice,
 * even if the job runs twice at once. A reminder whose email fails is released and tried next run.
 */
export async function runReminders(store: Store, today: string): Promise<ReminderRun> {
  const run: ReminderRun = { today, sent: [], failed: [], skipped: {} };
  const skip = (why: ReminderSkip) => (run.skipped[why] = (run.skipped[why] ?? 0) + 1);
  for (const c of await store.listReminderCandidatesAdmin()) {
    const decision = reminderDue(c.invoice, c.contractor, c.sentSteps, today);
    if ("skip" in decision) {
      skip(decision.skip);
      continue;
    }
    const { step } = decision;
    if (!(await store.claimReminderAdmin(c.invoice.id, step))) {
      skip("already_sent");
      continue;
    }
    const inv = await store.getInvoiceAdmin(c.invoice.id);
    // Read again after claiming: if it was paid or voided a moment ago, don't send.
    const recheck = inv ? reminderDue(inv, inv.contractor, c.sentSteps, today) : { skip: "not_sent" as const };
    if (!inv || "skip" in recheck) {
      await store.releaseReminderAdmin(c.invoice.id, step);
      skip("skip" in recheck ? recheck.skip : "not_sent");
      continue;
    }
    const res = await sendReminderEmail(inv, `${appUrl()}/pay/${inv.public_token}`, step).catch((err: Error) => ({
      ok: false as const,
      error: err.message,
    }));
    if (res.ok) {
      run.sent.push({ invoiceId: inv.id, step });
    } else {
      await store.releaseReminderAdmin(inv.id, step);
      run.failed.push({ invoiceId: inv.id, step, error: res.error });
    }
  }
  return run;
}
