"use client";

import { useActionState } from "react";
import { saveReminderSettingsAction } from "@/app/reminder-actions";
import type { ActionResult } from "@/app/actions";
import { FormMessage, SubmitButton } from "@/components/forms";
import { REMINDER_STEP_OPTIONS } from "@/lib/reminders";
import type { Contractor } from "@/lib/types";
import { useT } from "@/i18n/client";

export function ReminderSettings({ contractor: c }: { contractor: Contractor }) {
  const t = useT();
  const m = t.activity.settings;
  const [result, action] = useActionState<ActionResult | null, FormData>(saveReminderSettingsAction, null);
  return (
    <form action={action} className="space-y-4" data-testid="reminder-settings">
      <p className="text-sm text-muted">{m.body}</p>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="reminders_enabled" defaultChecked={c.reminders_enabled} className="h-4 w-4" />
        {m.enable}
      </label>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{m.when}</legend>
        {REMINDER_STEP_OPTIONS.map((d) => (
          <label key={d} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="reminder_days"
              value={d}
              defaultChecked={c.reminder_days.includes(d)}
              className="h-4 w-4"
            />
            {m.step(d)}
          </label>
        ))}
      </fieldset>
      <div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="alert_emails" defaultChecked={c.alert_emails} className="h-4 w-4" />
          {m.alerts}
        </label>
        <p className="mt-1 text-xs text-muted">{m.alertsHint(c.email)}</p>
      </div>
      <FormMessage result={result} />
      <SubmitButton>{t.common.save}</SubmitButton>
    </form>
  );
}
