"use server";

import { revalidatePath } from "next/cache";
import { requireContractor } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { getT } from "@/i18n/server";
import { cleanReminderDays } from "@/lib/reminders";
import type { ActionResult } from "@/app/actions";

/** Settings: turn automatic reminders on or off, pick when they go out, and alert emails. */
export async function saveReminderSettingsAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const { contractor } = await requireContractor();
  const t = await getT();
  const enabled = form.get("reminders_enabled") === "on";
  const days = cleanReminderDays(form.getAll("reminder_days").map((v) => Number(v)));
  if (enabled && days.length === 0) return { ok: false, error: t.activity.settings.pickOne };
  await getStore().updateContractor(contractor.id, {
    reminders_enabled: enabled,
    // Keep the last schedule when turning reminders off, so turning them back on restores it.
    reminder_days: days.length ? days : contractor.reminder_days,
    alert_emails: form.get("alert_emails") === "on",
  });
  revalidatePath("/settings");
  revalidatePath("/invoices", "layout");
  return { ok: true, message: t.activity.settings.saved };
}

/** Invoice page: leave one invoice out of automatic reminders, or put it back in. */
export async function setInvoiceRemindersAction(invoiceId: string, include: boolean): Promise<ActionResult> {
  const { contractor } = await requireContractor();
  const t = await getT();
  const inv = await getStore().getInvoice(contractor.id, invoiceId);
  if (!inv) return { ok: false, error: t.errors.invoiceNotFound };
  await getStore().setRemindersPaused(contractor.id, invoiceId, !include);
  revalidatePath(`/invoices/${invoiceId}`);
  return { ok: true, message: include ? t.activity.reminders.savedOn : t.activity.reminders.savedOff };
}
