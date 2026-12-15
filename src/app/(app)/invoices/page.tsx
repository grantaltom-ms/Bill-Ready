import Link from "next/link";
import { Plus } from "lucide-react";
import { requireContractor } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { fmtDate, fmtMoney, todayISO } from "@/lib/money";
import { StatusPill } from "@/components/status";
import { getLocale, getT } from "@/i18n/server";
import type { Customer, Invoice } from "@/lib/types";

type InvoiceWithCustomer = Invoice & { customer: Customer };

type GroupKey = "attention" | "waiting" | "notSent" | "paid" | "voided";

/** Which list an invoice sits in: anything late or bounced first, then what's out, drafts, paid, voided. */
function groupOf(i: InvoiceWithCustomer, today: string): GroupKey {
  if (i.status === "draft") return "notSent";
  if (i.status === "paid") return "paid";
  if (i.status === "void") return "voided";
  if (i.bank_payment_status === "failed" || (i.due_date < today && i.bank_payment_status !== "processing")) return "attention";
  return "waiting";
}

export default async function InvoicesPage() {
  const { contractor } = await requireContractor();
  const invoices = await getStore().listInvoices(contractor.id);
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const m = t.invoices.list;
  const today = todayISO();
  const order: GroupKey[] = ["attention", "waiting", "notSent", "paid", "voided"];
  const groups = order
    .map((key) => ({ key, items: invoices.filter((i) => groupOf(i, today) === key) }))
    .filter((g) => g.items.length > 0);

  return (
    <div className="pb-16">
      <h1>{m.title}</h1>
      {invoices.length === 0 ? (
        <p className="card mt-4 text-[15px] text-muted">{m.empty}</p>
      ) : (
        groups.map((g) => (
          <section key={g.key} data-testid={`group-${g.key}`}>
            <h2 className={`group-heading ${g.key === "attention" ? "text-warn" : ""}`}>{m.groupCount(m.groups[g.key], g.items.length)}</h2>
            <ul className="divide-y divide-line overflow-hidden rounded-2xl bg-card">
              {g.items.map((i) => (
                <li key={i.id}>
                  <Link href={`/invoices/${i.id}`} className="block px-4 py-3">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="truncate font-semibold">{i.customer.display_name}</span>
                      <span className="money shrink-0">{fmtMoney(i.total)}</span>
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                      <StatusPill status={i.status} dueDate={i.due_date} bank={i.bank_payment_status} viewed={i.first_viewed_at} />
                      <span className="text-sm text-muted">{m.meta(i.invoice_number, fmtDate(i.issue_date, locale), fmtDate(i.due_date, locale))}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
      <div className="fixed inset-x-0 bottom-[calc(4.5rem+1px+env(safe-area-inset-bottom))] z-10 bg-gradient-to-t from-background via-background/90 to-transparent px-4 pb-3 pt-4">
        <Link href="/invoices/new" className="btn-primary mx-auto w-full max-w-2xl">
          <Plus aria-hidden size={22} strokeWidth={2.5} />
          {m.newInvoice}
        </Link>
      </div>
    </div>
  );
}
