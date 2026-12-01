import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContractor } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { ExpenseForm } from "@/components/expense-form";

export default async function EditCostPage({ params }: { params: Promise<{ id: string; expenseId: string }> }) {
  const { id, expenseId } = await params;
  const { contractor } = await requireContractor();
  const store = getStore();
  const [project, [expense]] = await Promise.all([store.getProject(contractor.id, id), store.getExpenses(contractor.id, [expenseId])]);
  if (!project || !expense || expense.project_id !== project.id) notFound();
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-medium">Edit cost</h1>
        <Link href={`/projects/${project.id}`} className="text-sm text-accent">
          {project.name}
        </Link>
      </div>
      {expense.invoice_id && (
        <p className="callout text-sm">This cost is on an invoice, so its price is locked. You can still fix the wording or add a receipt.</p>
      )}
      <div className="card">
        <ExpenseForm projectId={project.id} expense={expense} />
      </div>
    </div>
  );
}
