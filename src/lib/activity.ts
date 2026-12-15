import type { Store } from "@/lib/db";
import { sendContractorAlert } from "@/lib/email";
import { fmtMoney } from "@/lib/money";
import { appUrl } from "@/lib/stripe";
import { MESSAGES } from "@/i18n/messages";
import type { Contractor, InvoiceEventKind, InvoiceWithDetails } from "@/lib/types";

type Alertable = Extract<InvoiceEventKind, "viewed" | "payment_started" | "payment_received" | "payment_failed">;
const ALERTS: Alertable[] = ["viewed", "payment_started", "payment_received", "payment_failed"];

/**
 * Record one step in an invoice's life (from a server path: webhook, pay page) and, when the
 * contractor wants alerts, email them about it in their language. A failed alert never stops the
 * step itself from being recorded.
 */
export async function recordActivity(
  store: Store,
  inv: InvoiceWithDetails & { contractor: Contractor },
  kind: InvoiceEventKind,
  extra: { amount?: number | null; detail?: string | null } = {},
): Promise<void> {
  await store.addInvoiceEventAdmin(inv.id, { kind, amount: extra.amount ?? null, detail: extra.detail ?? null });
  if (!(ALERTS as InvoiceEventKind[]).includes(kind)) return;
  const c = inv.contractor;
  if (!c.alert_emails || !c.email) return;
  const m = MESSAGES[c.locale].activity.alert;
  const amount = fmtMoney(extra.amount ?? Math.max(0, inv.total - inv.amount_paid));
  const who = inv.customer.display_name;
  const n = inv.invoice_number;
  const text: Record<Alertable, [string, string]> = {
    viewed: [m.viewedSubject(n, who), m.viewedBody(n, who, amount)],
    payment_started: [m.startedSubject(n, who), m.startedBody(n, who, amount)],
    payment_received: [m.paidSubject(n, who), m.paidBody(n, who, amount)],
    payment_failed: [m.failedSubject(n, who), m.failedBody(n, who, amount)],
  };
  const [subject, body] = text[kind as Alertable];
  const res = await sendContractorAlert(c.email, subject, body, `${appUrl()}/invoices/${inv.id}`, m.openInvoice).catch(
    (err: Error) => ({ ok: false as const, error: err.message }),
  );
  if (!res.ok) console.error("Contractor alert failed", inv.id, kind, res.error);
}
