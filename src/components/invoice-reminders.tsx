"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { setInvoiceRemindersAction } from "@/app/reminder-actions";
import type { ActionResult } from "@/app/actions";
import { FormMessage } from "@/components/forms";
import { useT } from "@/i18n/client";

/** The invoice page's reminder card: where reminders stand for this invoice, and its on/off switch. */
export function InvoiceReminders({
  invoiceId,
  note,
  businessOn,
  paused,
  canToggle,
}: {
  invoiceId: string;
  /** What's true right now, already worded (next date, none left, paused, …). */
  note: string;
  businessOn: boolean;
  paused: boolean;
  canToggle: boolean;
}) {
  const m = useT().activity.reminders;
  const [msg, setMsg] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  return (
    <section className="card space-y-2" data-testid="invoice-reminders">
      <h2 className="font-medium">{m.heading}</h2>
      <p className="text-sm text-muted" data-testid="reminder-note">
        {note}
      </p>
      {!businessOn ? (
        <Link href="/settings#reminders" className="text-sm text-accent">
          {m.openSettings}
        </Link>
      ) : (
        canToggle && (
          <button
            type="button"
            className="btn-secondary w-full"
            disabled={pending}
            onClick={() => start(async () => setMsg(await setInvoiceRemindersAction(invoiceId, paused)))}
          >
            {paused ? m.include : m.leaveOut}
          </button>
        )
      )}
      <FormMessage result={msg} />
    </section>
  );
}
