import Link from "next/link";
import { requireContractor } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { addDaysISO, todayISO } from "@/lib/money";
import { InvoiceForm } from "@/components/invoice-form";
import { linesFromExpenseParam } from "@/lib/expense-lines";
import { getT } from "@/i18n/server";

export default async function NewInvoicePage({ searchParams }: { searchParams: Promise<{ customer?: string; project?: string; expenses?: string }> }) {
  const { customer, project, expenses } = await searchParams;
  const { contractor } = await requireContractor();
  const store = getStore();
  const m = (await getT()).invoices.newPage;
  const [customers, projects, fromCosts] = await Promise.all([
    store.listCustomers(contractor.id),
    store.listProjects(contractor.id),
    linesFromExpenseParam(contractor.id, expenses),
  ]);
  const chosenProject = projects.find((p) => p.id === (fromCosts.projectId ?? project));
  const today = todayISO();
  if (customers.length === 0) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-medium">{m.title}</h1>
        <div className="card space-y-3">
          <p className="text-sm text-muted">{m.needCustomer}</p>
          <Link href="/customers/new?next=/invoices/new" className="btn-primary w-full">
            {m.addFirstCustomer}
          </Link>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">{m.title}</h1>
      {chosenProject && fromCosts.lines.length > 0 && (
        <p className="callout text-sm" data-testid="costs-added">
          {m.costsAdded(fromCosts.lines.length, chosenProject.name)}
        </p>
      )}
      {fromCosts.skipped > 0 && (
        <p className="callout callout-error text-sm">
          {m.costsSkipped(fromCosts.skipped)}
        </p>
      )}
      <InvoiceForm
        customers={customers}
        projects={projects.filter((p) => p.status === "active" || p.id === chosenProject?.id)}
        extraLines={fromCosts.lines}
        defaults={{
          customer_id: chosenProject?.customer_id ?? customer ?? "",
          project_id: chosenProject?.id ?? "",
          issue_date: today,
          due_date: addDaysISO(today, 30),
          tax_rate_pct: Math.round(contractor.default_tax_rate * 10000) / 100,
        }}
      />
    </div>
  );
}
