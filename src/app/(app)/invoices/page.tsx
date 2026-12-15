import Link from "next/link";
import { requireContractor } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { fmtDate, fmtMoney } from "@/lib/money";
import { StatusPill } from "@/components/status";
import { getLocale, getT } from "@/i18n/server";

export default async function InvoicesPage() {
  const { contractor } = await requireContractor();
  const invoices = await getStore().listInvoices(contractor.id);
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const m = t.invoices.list;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-medium">{m.title}</h1>
        <Link href="/invoices/new" className="btn-primary">
          {m.newInvoice}
        </Link>
      </div>
      {invoices.length === 0 ? (
        <p className="card text-sm text-muted">{m.empty}</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-card">
          {invoices.map((i) => (
            <li key={i.id}>
              <Link href={`/invoices/${i.id}`} className="flex items-center justify-between px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate font-medium">{i.customer.display_name}</p>
                  <p className="text-xs text-muted">{m.meta(i.invoice_number, fmtDate(i.issue_date, locale), fmtDate(i.due_date, locale))}</p>
                </div>
                <div className="ml-3 flex flex-col items-end gap-1">
                  <span className="font-semibold">{fmtMoney(i.total)}</span>
                  <StatusPill status={i.status} dueDate={i.due_date} bank={i.bank_payment_status} viewed={i.first_viewed_at} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
