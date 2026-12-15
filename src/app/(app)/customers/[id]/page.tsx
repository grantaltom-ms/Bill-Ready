import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContractor } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { fmtMoney } from "@/lib/money";
import { StatusPill } from "@/components/status";
import { CustomerForm } from "@/components/customer-form";
import { getT } from "@/i18n/server";

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { contractor } = await requireContractor();
  const store = getStore();
  const customer = await store.getCustomer(contractor.id, id);
  if (!customer) notFound();
  const [allInvoices, allProjects] = await Promise.all([store.listInvoices(contractor.id), store.listProjects(contractor.id)]);
  const invoices = allInvoices.filter((i) => i.customer_id === id);
  const projects = allProjects.filter((p) => p.customer_id === id);
  const t = await getT();
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-medium">{customer.display_name}</h1>
        <Link href={`/invoices/new?customer=${customer.id}`} className="btn-primary">
          {t.customers.detail.newInvoice}
        </Link>
      </div>
      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-medium">{t.customers.detail.projects}</h2>
          <Link href={`/projects/new?customer=${customer.id}`} className="text-sm text-accent">
            {t.customers.detail.newProject}
          </Link>
        </div>
        {projects.length === 0 ? (
          <p className="card text-sm text-muted">{t.customers.detail.noProjects}</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-card">
            {projects.map((p) => (
              <li key={p.id}>
                <Link href={`/projects/${p.id}`} className="flex items-center justify-between px-4 py-3">
                  <span className="truncate">{p.name}</span>
                  <span className="text-sm text-muted tabular-nums">{t.customers.detail.spent(fmtMoney(p.cost_total))}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h2 className="mb-2 font-medium">{t.customers.detail.invoices}</h2>
        {invoices.length === 0 ? (
          <p className="card text-sm text-muted">{t.customers.detail.noInvoices}</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-card">
            {invoices.map((i) => (
              <li key={i.id}>
                <Link href={`/invoices/${i.id}`} className="flex items-center justify-between px-4 py-3">
                  <span>#{i.invoice_number} · {i.issue_date}</span>
                  <span className="flex items-center gap-2">
                    <span className="font-semibold">{fmtMoney(i.total)}</span>
                    <StatusPill status={i.status} dueDate={i.due_date} bank={i.bank_payment_status} viewed={i.first_viewed_at} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="card">
        <h2 className="mb-3 font-medium">{t.customers.detail.details}</h2>
        <CustomerForm customer={customer} />
      </section>
    </div>
  );
}
