import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContractor } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { fmtMoney } from "@/lib/money";
import { StatusPill } from "@/components/status";
import { CustomerForm } from "@/components/customer-form";

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { contractor } = await requireContractor();
  const store = getStore();
  const customer = await store.getCustomer(contractor.id, id);
  if (!customer) notFound();
  const [allInvoices, allProjects] = await Promise.all([store.listInvoices(contractor.id), store.listProjects(contractor.id)]);
  const invoices = allInvoices.filter((i) => i.customer_id === id);
  const projects = allProjects.filter((p) => p.customer_id === id);
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-medium">{customer.display_name}</h1>
        <Link href={`/invoices/new?customer=${customer.id}`} className="btn-primary">
          New invoice
        </Link>
      </div>
      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-medium">Projects</h2>
          <Link href={`/projects/new?customer=${customer.id}`} className="text-sm text-accent">
            New project
          </Link>
        </div>
        {projects.length === 0 ? (
          <p className="card text-sm text-muted">No projects for this customer yet.</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-card">
            {projects.map((p) => (
              <li key={p.id}>
                <Link href={`/projects/${p.id}`} className="flex items-center justify-between px-4 py-3">
                  <span className="truncate">{p.name}</span>
                  <span className="text-sm text-muted tabular-nums">{fmtMoney(p.cost_total)} spent</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h2 className="mb-2 font-medium">Invoices</h2>
        {invoices.length === 0 ? (
          <p className="card text-sm text-muted">No invoices for this customer yet.</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-card">
            {invoices.map((i) => (
              <li key={i.id}>
                <Link href={`/invoices/${i.id}`} className="flex items-center justify-between px-4 py-3">
                  <span>#{i.invoice_number} · {i.issue_date}</span>
                  <span className="flex items-center gap-2">
                    <span className="font-semibold">{fmtMoney(i.total)}</span>
                    <StatusPill status={i.status} dueDate={i.due_date} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="card">
        <h2 className="mb-3 font-medium">Details</h2>
        <CustomerForm customer={customer} />
      </section>
    </div>
  );
}
