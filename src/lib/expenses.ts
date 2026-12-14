import { round2 } from "@/lib/money";
import type { Expense, NewLine } from "@/lib/types";
import type { Messages } from "@/i18n/messages";

/**
 * What the customer is charged for one cost: the cost plus the contractor's markup.
 * The markup is folded into the line price (the customer sees one number per item),
 * the same way most contractors quote materials.
 */
export function billedAmount(e: Pick<Expense, "amount" | "markup_pct">): number {
  return round2(e.amount * (1 + (e.markup_pct || 0) / 100));
}

/** The markup alone, in dollars. */
export function markupAmount(e: Pick<Expense, "amount" | "markup_pct">): number {
  return round2(billedAmount(e) - e.amount);
}

export function expenseLabel(e: Pick<Expense, "vendor" | "description">): string {
  return e.vendor ? `${e.description} (${e.vendor})` : e.description;
}

/** Turn a cost into an invoice line. The contractor can still edit it before saving. */
export function expenseToLine(e: Expense): NewLine {
  return {
    description: expenseLabel(e),
    quantity: 1,
    rate: billedAmount(e),
    taxable: e.taxable,
    expense_id: e.id,
  };
}

/** Can this cost go on an invoice right now? */
export function isBillable(e: Pick<Expense, "billable" | "invoice_id">): boolean {
  return e.billable && !e.invoice_id;
}

/** How a cost is priced, in the contractor's language (the cost list on the project page). */
export function pricingLabel(e: Pick<Expense, "billable" | "markup_pct" | "taxable">, t: Messages): string {
  const m = t.projects.pricing;
  if (!e.billable) return m.notBilled;
  const base = e.markup_pct > 0 ? m.markupPct(trimPct(e.markup_pct)) : m.atCost;
  return e.taxable ? m.taxable(base) : base;
}

function trimPct(n: number): string {
  return String(Math.round(n * 1000) / 1000);
}

export interface ProjectTotals {
  cost: number; // everything spent on the job
  billableCost: number; // spent and meant to be billed
  billedCost: number; // cost already on an invoice
  unbilledCost: number; // cost waiting to be billed
  unbilledCharge: number; // what the waiting costs will bill for, markup included, before tax
  unbilledCount: number;
}

export function projectTotals(expenses: Expense[]): ProjectTotals {
  const t: ProjectTotals = { cost: 0, billableCost: 0, billedCost: 0, unbilledCost: 0, unbilledCharge: 0, unbilledCount: 0 };
  for (const e of expenses) {
    t.cost = round2(t.cost + e.amount);
    if (!e.billable) continue;
    t.billableCost = round2(t.billableCost + e.amount);
    if (e.invoice_id) t.billedCost = round2(t.billedCost + e.amount);
    else {
      t.unbilledCost = round2(t.unbilledCost + e.amount);
      t.unbilledCharge = round2(t.unbilledCharge + billedAmount(e));
      t.unbilledCount++;
    }
  }
  return t;
}
