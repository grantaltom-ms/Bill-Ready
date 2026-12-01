"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { billExpensesAction, deleteExpenseAction } from "@/app/actions";
import { billedAmount, isBillable, pricingLabel } from "@/lib/expenses";
import { fmtMoney } from "@/lib/money";
import type { Expense, Invoice } from "@/lib/types";

/**
 * The costs on one project. Unbilled costs have a checkbox; the contractor ticks the ones
 * to bill and sends them to a new invoice (or an open draft) as editable lines.
 */
export function ExpenseList({
  projectId,
  expenses,
  invoices,
}: {
  projectId: string;
  expenses: Expense[];
  invoices: Pick<Invoice, "id" | "invoice_number" | "status">[];
}) {
  const ready = expenses.filter(isBillable);
  // Every unbilled cost starts ticked (new ones too); the contractor unticks what to hold back.
  const [skipped, setSkipped] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const byId = useMemo(() => new Map(invoices.map((i) => [i.id, i])), [invoices]);
  const drafts = invoices.filter((i) => i.status === "draft");
  const pickedReady = ready.filter((e) => !skipped.has(e.id));
  const pickedCharge = pickedReady.reduce((a, e) => a + billedAmount(e), 0);

  const toggle = (id: string) =>
    setSkipped((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  if (expenses.length === 0) {
    return <p className="card text-sm text-muted">No costs yet. Add materials, rentals or subcontractor bills as you pay them.</p>;
  }

  return (
    <form action={billExpensesAction} className="space-y-3">
      <input type="hidden" name="project_id" value={projectId} />
      <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-card">
        {expenses.map((e) => {
          const inv = e.invoice_id ? byId.get(e.invoice_id) : undefined;
          const canBill = isBillable(e);
          return (
            <li key={e.id} className="flex items-start gap-3 px-4 py-3" data-testid="expense-row">
              {canBill ? (
                <input
                  type="checkbox"
                  name="expense_id"
                  value={e.id}
                  aria-label={`Bill ${e.description}`}
                  className="mt-1 shrink-0"
                  style={{ width: 18, height: 18, padding: 0 }}
                  checked={!skipped.has(e.id)}
                  onChange={() => toggle(e.id)}
                />
              ) : (
                <span className="mt-1 shrink-0" style={{ width: 18, height: 18 }} aria-hidden />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="truncate font-medium">{e.description}</p>
                  <span className="shrink-0 tabular-nums">{fmtMoney(e.amount)}</span>
                </div>
                <p className="text-xs text-muted">
                  {[e.expense_date, e.vendor].filter(Boolean).join(" · ")}
                  {" · "}
                  {pricingLabel(e)}
                  {e.billable && e.markup_pct > 0 ? ` → ${fmtMoney(billedAmount(e))}` : ""}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-3 text-xs">
                  {inv ? (
                    <Link href={`/invoices/${inv.id}`} className="pill bg-evergreen/10 text-evergreen" data-testid="billed-pill">
                      Billed on #{inv.invoice_number}
                    </Link>
                  ) : e.billable ? (
                    <span className="pill bg-amber/20 text-brick">Not billed yet</span>
                  ) : null}
                  {e.receipt_path && (
                    <a href={`/api/expenses/${e.id}/receipt`} target="_blank" rel="noreferrer" className="text-accent">
                      Receipt
                    </a>
                  )}
                  {!inv && (
                    <>
                      <Link href={`/projects/${projectId}/costs/${e.id}`} className="text-accent">
                        Edit
                      </Link>
                      <button
                        type="button"
                        className="text-muted"
                        disabled={pending}
                        aria-label={`Delete ${e.description}`}
                        onClick={() => {
                          if (!window.confirm(`Delete "${e.description}"?`)) return;
                          start(async () => {
                            const r = await deleteExpenseAction(e.id);
                            setError(r.ok ? null : r.error);
                          });
                        }}
                      >
                        Delete
                      </button>
                    </>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className="callout callout-error">
          {error}
        </p>
      )}
      {ready.length > 0 && (
        <div className="card space-y-2">
          <p className="text-sm">
            {pickedReady.length} of {ready.length} unbilled {ready.length === 1 ? "cost" : "costs"} picked ·{" "}
            <span className="font-semibold tabular-nums" data-testid="picked-charge">
              {fmtMoney(pickedCharge)}
            </span>{" "}
            before tax
          </p>
          {drafts.length > 0 && (
            <div>
              <label htmlFor="target">Put them on</label>
              <select id="target" name="target" defaultValue="new">
                <option value="new">A new invoice</option>
                {drafts.map((d) => (
                  <option key={d.id} value={d.id}>
                    Draft invoice #{d.invoice_number}
                  </option>
                ))}
              </select>
            </div>
          )}
          <button type="submit" className="btn-primary w-full" disabled={pickedReady.length === 0}>
            Bill selected costs
          </button>
        </div>
      )}
    </form>
  );
}
