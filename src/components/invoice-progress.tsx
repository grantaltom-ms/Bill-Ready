import { Check, X } from "lucide-react";
import { fmtDate, fmtMoney } from "@/lib/money";
import type { Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import type { InvoiceEvent, InvoiceWithDetails } from "@/lib/types";

type Step = { key: string; label: string; at: string | null; tone?: "bad" };

/**
 * Where an invoice stands, as four steps (sent → opened → payment started → money arrived, or
 * bounced), followed by everything that happened to it, newest first.
 */
export function InvoiceProgress({
  invoice,
  events,
  t,
  locale,
}: {
  invoice: InvoiceWithDetails;
  events: InvoiceEvent[];
  t: Messages;
  locale: Locale;
}) {
  const m = t.activity;
  const latest = (kind: InvoiceEvent["kind"]) => events.find((e) => e.kind === kind)?.created_at ?? null;
  const day = (iso: string | null) => (iso ? fmtDate(iso.slice(0, 10), locale) : null);
  const started =
    invoice.bank_payment_status === "processing" || invoice.bank_payment_status === "failed" || invoice.status === "paid"
      ? (latest("payment_started") ?? invoice.bank_payment_updated_at)
      : null;
  const bounced = invoice.status !== "paid" && invoice.bank_payment_status === "failed";
  const steps: Step[] = [
    { key: "sent", label: m.tracker.sent, at: invoice.sent_at },
    { key: "opened", label: m.tracker.opened, at: invoice.first_viewed_at },
    { key: "started", label: m.tracker.paymentStarted, at: started },
    bounced
      ? { key: "bounced", label: m.tracker.bounced, at: invoice.bank_payment_updated_at, tone: "bad" }
      : { key: "paid", label: m.tracker.paid, at: invoice.paid_at },
  ];

  const describe = (e: InvoiceEvent): string => {
    const amount = fmtMoney(e.amount ?? 0);
    switch (e.kind) {
      case "sent":
        return m.timeline.sent;
      case "viewed":
        return m.timeline.viewed;
      case "reminder":
        return m.timeline.reminder(e.step ?? 0);
      case "payment_started":
        return m.timeline.paymentStarted(amount);
      case "payment_received":
        return m.timeline.paymentReceived(amount);
      case "payment_failed":
        return m.timeline.paymentFailed(amount);
    }
  };

  return (
    <section className="card space-y-4" data-testid="invoice-progress">
      <div>
        <h2 className="mb-3 text-lg">{m.tracker.heading}</h2>
        <ol className="grid grid-cols-4 gap-1 text-center text-sm">
          {steps.map((s) => (
            <li key={s.key} data-testid={`step-${s.key}`} data-done={s.at ? "true" : "false"} className="flex flex-col items-center gap-1">
              <span
                aria-hidden
                className={`flex h-8 w-8 items-center justify-center rounded-full ${
                  s.at
                    ? s.tone === "bad"
                      ? "bg-brick text-white"
                      : "bg-evergreen text-white"
                    : "border-2 border-dashed border-line-strong"
                }`}
              >
                {s.at && (s.tone === "bad" ? <X size={18} strokeWidth={3} /> : <Check size={18} strokeWidth={3} />)}
              </span>
              <span className={`block font-semibold ${s.tone === "bad" ? "text-brick" : ""}`}>{s.label}</span>
              <span className="block text-muted">{day(s.at) ?? m.tracker.notYet}</span>
            </li>
          ))}
        </ol>
        {invoice.status !== "draft" && !invoice.first_viewed_at && (
          <p className="mt-2 text-sm text-muted">{m.tracker.openedHint}</p>
        )}
      </div>
      <div>
        <h3 className="mb-1 text-sm font-medium">{m.timeline.heading}</h3>
        {events.length === 0 ? (
          <p className="text-sm text-muted">{m.timeline.empty}</p>
        ) : (
          <ul className="divide-y divide-line text-sm" data-testid="activity-list">
            {events.map((e) => (
              <li key={e.id} className="flex justify-between gap-3 py-1.5" data-kind={e.kind}>
                <span>{describe(e)}</span>
                <span className="shrink-0 text-xs text-muted">{day(e.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
