import { notFound } from "next/navigation";
import { requireContractor } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { InvoiceForm } from "@/components/invoice-form";
import { linesFromExpenseParam } from "@/lib/expense-lines";

export default async function EditInvoicePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ expenses?: string }>;
}) {
  const { id } = await params;
  const { expenses } = await searchParams;
  const { contractor } = await requireContractor();
  const store = getStore();
  const [invoice, customers, projects, fromCosts] = await Promise.all([
    store.getInvoice(contractor.id, id),
    store.listCustomers(contractor.id),
    store.listProjects(contractor.id),
    linesFromExpenseParam(contractor.id, expenses, id),
  ]);
  if (!invoice) notFound();
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">Edit invoice #{invoice.invoice_number}</h1>
      {fromCosts.lines.length > 0 && (
        <p className="callout text-sm" data-testid="costs-added">
          Added {fromCosts.lines.length} {fromCosts.lines.length === 1 ? "cost" : "costs"} to the bottom. Check them, then save.
        </p>
      )}
      <InvoiceForm
        customers={customers}
        projects={projects}
        invoice={invoice}
        extraLines={fromCosts.lines}
        defaults={{ customer_id: invoice.customer_id, project_id: invoice.project_id ?? fromCosts.projectId ?? "", issue_date: invoice.issue_date, due_date: invoice.due_date, tax_rate_pct: invoice.tax_rate * 100 }}
      />
    </div>
  );
}
