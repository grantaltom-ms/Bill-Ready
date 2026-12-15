import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContractor } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { projectTotals } from "@/lib/expenses";
import { fmtDate, fmtMoney } from "@/lib/money";
import { getLocale, getT } from "@/i18n/server";
import { StatusPill } from "@/components/status";
import { ExpenseForm } from "@/components/expense-form";
import { ExpenseList } from "@/components/expense-list";
import { ReceiptScan } from "@/components/receipt-scan";
import { ProjectForm } from "@/components/project-form";

export default async function ProjectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ pick?: string }> }) {
  const { id } = await params;
  const { pick } = await searchParams;
  const { contractor } = await requireContractor();
  const store = getStore();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const m = t.projects.page;
  const project = await store.getProject(contractor.id, id);
  if (!project) notFound();
  const [expenses, allInvoices, customers] = await Promise.all([
    store.listExpenses(contractor.id, id),
    store.listInvoices(contractor.id),
    store.listCustomers(contractor.id),
  ]);
  const totals = projectTotals(expenses);
  const linked = new Set(expenses.map((e) => e.invoice_id).filter(Boolean));
  const invoices = allInvoices.filter((i) => i.project_id === id || linked.has(i.id) || (i.status === "draft" && i.customer_id === project.customer_id));
  const projectInvoices = invoices.filter((i) => i.project_id === id || linked.has(i.id));

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-xl font-medium">{project.name}</h1>
          {project.status === "done" && <span className="pill bg-cream text-muted">{m.doneBadge}</span>}
        </div>
        <Link href={`/customers/${project.customer.id}`} className="text-sm text-accent">
          {project.customer.display_name}
        </Link>
        {project.site_address && <p className="text-sm text-muted">{project.site_address}</p>}
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Stat label={m.spent} value={fmtMoney(totals.cost)} />
        <Stat label={m.billed} value={fmtMoney(totals.billedCost)} />
        <Stat label={m.toBill} value={fmtMoney(totals.unbilledCharge)} testId="to-bill" tone={totals.unbilledCount > 0 ? "warn" : undefined} />
      </div>

      <section>
        <h2 className="mb-2 font-medium">{m.costs}</h2>
        {pick === "none" && (
          <p role="alert" className="callout callout-error mb-2">
            {m.pickNone}
          </p>
        )}
        <ExpenseList
          projectId={project.id}
          expenses={expenses}
          invoices={invoices.map((i) => ({ id: i.id, invoice_number: i.invoice_number, status: i.status }))}
        />
      </section>

      <section className="card">
        <h2 className="mb-2 font-medium">{m.scanHeading}</h2>
        <ReceiptScan projectId={project.id} />
      </section>

      <section className="card">
        <h2 className="mb-3 font-medium">{m.addByHand}</h2>
        <ExpenseForm projectId={project.id} />
      </section>

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-medium">{m.invoices}</h2>
          <Link href={`/invoices/new?project=${project.id}`} className="text-sm text-accent">
            {m.newInvoice}
          </Link>
        </div>
        {projectInvoices.length === 0 ? (
          <p className="card text-sm text-muted">{m.noInvoices}</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-card">
            {projectInvoices.map((i) => (
              <li key={i.id}>
                <Link href={`/invoices/${i.id}`} className="flex items-center justify-between px-4 py-3">
                  <span>
                    #{i.invoice_number} · {fmtDate(i.issue_date, locale)}
                  </span>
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

      <details className="card">
        <summary className="cursor-pointer font-medium">{m.details}</summary>
        <div className="mt-3">
          <ProjectForm customers={customers} project={project} />
        </div>
      </details>
    </div>
  );
}

function Stat({ label, value, tone, testId }: { label: string; value: string; tone?: "warn"; testId?: string }) {
  return (
    <div className="card px-3 py-3">
      <p className="text-xs text-muted">{label}</p>
      <p className={`mt-1 text-base font-semibold tabular-nums ${tone === "warn" ? "text-warn" : ""}`} data-testid={testId}>
        {value}
      </p>
    </div>
  );
}
