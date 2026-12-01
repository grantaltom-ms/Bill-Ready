import { getStore } from "@/lib/db";
import { expenseToLine, isBillable } from "@/lib/expenses";
import type { NewLine } from "@/lib/types";

/**
 * Turns `?expenses=id1,id2` from the project page into invoice lines.
 * Skips costs that aren't this contractor's, are marked "don't bill", or are already
 * on another invoice (unless that invoice is the one being edited).
 */
export async function linesFromExpenseParam(
  contractorId: string,
  param: string | undefined,
  editingInvoiceId?: string,
): Promise<{ lines: NewLine[]; projectId: string | null; skipped: number }> {
  const ids = [...new Set((param ?? "").split(",").map((s) => s.trim()).filter((s) => /^[0-9a-f-]{36}$/i.test(s)))].slice(0, 200);
  if (ids.length === 0) return { lines: [], projectId: null, skipped: 0 };
  const expenses = await getStore().getExpenses(contractorId, ids);
  const usable = expenses
    .filter((e) => isBillable(e) || (e.billable && editingInvoiceId && e.invoice_id === editingInvoiceId))
    .sort((a, b) => a.expense_date.localeCompare(b.expense_date) || a.created_at.localeCompare(b.created_at));
  return {
    lines: usable.map(expenseToLine),
    projectId: usable[0]?.project_id ?? null,
    skipped: ids.length - usable.length,
  };
}
