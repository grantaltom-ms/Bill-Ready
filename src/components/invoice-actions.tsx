"use client";

import { useActionState, useState, useTransition } from "react";
import { markSentAction, recordPaymentAction, sendInvoiceAction, voidInvoiceAction, type ActionResult } from "@/app/actions";
import { FormMessage, SubmitButton } from "@/components/forms";
import { todayISO } from "@/lib/money";
import type { InvoiceWithDetails } from "@/lib/types";
import { useT } from "@/i18n/client";

export function InvoiceActions({ invoice, payUrl }: { invoice: InvoiceWithDetails; payUrl: string }) {
  const m = useT().invoices.actions;
  const [msg, setMsg] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  const [showPayment, setShowPayment] = useState(false);
  const [payResult, payAction] = useActionState<ActionResult | null, FormData>(recordPaymentAction, null);
  const due = invoice.total - invoice.amount_paid;
  // After a payment saves, fold the form away until "Record payment" is pressed again.
  const [seenResult, setSeenResult] = useState<ActionResult | null>(null);
  const formOpen = showPayment && !(payResult?.ok && payResult !== seenResult);
  const closed = invoice.status === "paid" || invoice.status === "void";
  // A draft can't go out until the contractor has said where the work was done (sets the sales tax).
  const needsCity = invoice.status === "draft" && !invoice.work_city;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(payUrl);
      setMsg({ ok: true, message: m.linkCopied });
    } catch {
      setMsg({ ok: false, error: payUrl });
    }
  };

  return (
    <div className="space-y-3">
      {!closed && (
        <div className="grid grid-cols-2 gap-2">
          <button
            className="btn-primary col-span-2"
            disabled={pending || !invoice.customer.email || needsCity}
            onClick={() => start(async () => setMsg(await sendInvoiceAction(invoice.id)))}
            title={needsCity ? m.answerCityFirst : invoice.customer.email ? undefined : m.addEmailFirst}
          >
            {pending ? m.sending : invoice.status === "draft" ? m.emailInvoice : m.resendEmail}
          </button>
          <button className="btn-secondary" onClick={copyLink} type="button">
            {m.copyPayLink}
          </button>
          {invoice.status === "draft" ? (
            <button className="btn-secondary" disabled={pending || needsCity} onClick={() => start(async () => setMsg(await markSentAction(invoice.id)))}>
              {m.markSent}
            </button>
          ) : (
            <button
              className="btn-secondary"
              type="button"
              onClick={() => {
                setSeenResult(payResult);
                setShowPayment(!formOpen);
              }}
            >
              {m.recordPayment}
            </button>
          )}
        </div>
      )}
      {needsCity && !closed && (
        <p className="text-xs text-muted" data-testid="needs-city">
          {m.needsCity}
        </p>
      )}
      <FormMessage result={msg} />
      {payResult?.ok && !formOpen && <FormMessage result={payResult} />}

      {formOpen && !closed && (
        <form action={payAction} className="card space-y-3">
          <input type="hidden" name="invoice_id" value={invoice.id} />
          <h3 className="font-medium">{m.recordAPayment}</h3>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="amount">{m.amount}</label>
              <input id="amount" name="amount" type="number" step="0.01" min="0.01" inputMode="decimal" defaultValue={due.toFixed(2)} required />
            </div>
            <div>
              <label htmlFor="method">{m.method}</label>
              <select id="method" name="method" defaultValue="check">
                <option value="check">{m.methodCheck}</option>
                <option value="cash">{m.methodCash}</option>
                <option value="ach">{m.methodAch}</option>
                <option value="card">{m.methodCard}</option>
                <option value="other">{m.methodOther}</option>
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="received_at">{m.receivedOn}</label>
            <input id="received_at" name="received_at" type="date" defaultValue={todayISO()} required />
          </div>
          <div>
            <label htmlFor="note">{m.note}</label>
            <input id="note" name="note" />
          </div>
          <FormMessage result={payResult} />
          <SubmitButton pendingText={m.recording}>{m.savePayment}</SubmitButton>
        </form>
      )}

      {!closed && (
        <button
          className="btn-ghost w-full text-danger"
          disabled={pending}
          onClick={() => {
            if (confirm(m.voidConfirm)) start(async () => setMsg(await voidInvoiceAction(invoice.id)));
          }}
        >
          {m.voidInvoice}
        </button>
      )}
    </div>
  );
}
