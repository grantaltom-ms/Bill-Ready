"use client";

import { useT } from "@/i18n/client";
import type { BankPaymentStatus, InvoiceStatus } from "@/lib/types";

const styles: Record<InvoiceStatus, string> = {
  draft: "bg-cream text-muted",
  sent: "bg-navy/10 text-navy",
  paid: "bg-evergreen/10 text-evergreen",
  overdue: "bg-amber/20 text-brick",
  void: "bg-cream text-muted line-through",
};

export function StatusPill({
  status,
  dueDate,
  bank,
  viewed,
}: {
  status: InvoiceStatus;
  dueDate?: string;
  /** An online bank transfer in flight or failed; shown next to the status until it settles. */
  bank?: BankPaymentStatus | null;
  /** When the customer first opened the invoice; shows "opened" until a payment starts. */
  viewed?: string | null;
}) {
  const t = useT();
  let s: InvoiceStatus = status;
  if (s === "sent" && dueDate && dueDate < new Date().toISOString().slice(0, 10)) s = "overdue";
  const main = <span className={`pill ${styles[s]}`}>{t.common.status[s]}</span>;
  if (status === "paid" || status === "void") return main;
  if (!bank) {
    if (!viewed || status !== "sent") return main;
    return (
      <span className="inline-flex flex-wrap justify-end gap-1">
        {main}
        <span className="pill bg-evergreen/10 text-evergreen" data-testid="opened-status">
          {t.common.status.opened}
        </span>
      </span>
    );
  }
  return (
    <span className="inline-flex flex-wrap justify-end gap-1">
      {main}
      <span
        className={`pill ${bank === "processing" ? "bg-amber/20 text-navy" : "bg-brick/10 text-brick"}`}
        data-testid="bank-status"
      >
        {bank === "processing" ? t.common.status.transferPending : t.common.status.transferFailed}
      </span>
    </span>
  );
}
