import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContractor } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { ExpenseForm } from "@/components/expense-form";
import { getT } from "@/i18n/server";

export default async function EditCostPage({ params }: { params: Promise<{ id: string; expenseId: string }> }) {
  const { id, expenseId } = await params;
  const { contractor } = await requireContractor();
  const store = getStore();
  const t = await getT();
  const [project, [expense]] = await Promise.all([store.getProject(contractor.id, id), store.getExpenses(contractor.id, [expenseId])]);
  if (!project || !expense || expense.project_id !== project.id) notFound();
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-medium">{t.projects.editCost.title}</h1>
        <Link href={`/projects/${project.id}`} className="text-sm text-accent">
          {project.name}
        </Link>
      </div>
      {expense.invoice_id && (
        <p className="callout text-sm">{t.projects.editCost.locked}</p>
      )}
      <div className="card">
        <ExpenseForm projectId={project.id} expense={expense} />
      </div>
    </div>
  );
}
