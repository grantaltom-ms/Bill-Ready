"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { saveExpenseAction, type ActionResult } from "@/app/actions";
import { FormMessage, SubmitButton } from "@/components/forms";
import { billedAmount } from "@/lib/expenses";
import { fmtMoney, todayISO } from "@/lib/money";
import type { Expense } from "@/lib/types";
import { PricingChoice, type Pricing } from "@/components/pricing-choice";
import { shrinkImage } from "@/lib/shrink-image";
import { useT } from "@/i18n/client";

/** The global input style makes every input full width; a checkbox needs its own size. */
const CHECKBOX = { width: 18, height: 18, padding: 0 } as const;

const pricingOf = (e?: Expense): Pricing => (!e ? "cost" : !e.billable ? "none" : e.markup_pct > 0 ? "markup" : "cost");

/**
 * Add or edit one project cost. New costs default to "bill at cost", the safest choice;
 * the contractor picks a markup or "don't bill" per cost.
 */
export function ExpenseForm({ projectId, expense, defaultMarkup = 15 }: { projectId: string; expense?: Expense; defaultMarkup?: number }) {
  const [result, action] = useActionState<ActionResult | null, FormData>(saveExpenseAction, null);
  const t = useT();
  const m = t.projects.cost;
  const formRef = useRef<HTMLFormElement>(null);
  const [pricing, setPricing] = useState<Pricing>(pricingOf(expense));
  const [amount, setAmount] = useState(expense ? String(expense.amount) : "");
  const [markup, setMarkup] = useState(expense && expense.markup_pct > 0 ? String(expense.markup_pct) : String(defaultMarkup));
  const [taxable, setTaxable] = useState(expense?.taxable ?? false);
  const [resizing, setResizing] = useState(false);
  // Mark the form once it's interactive, so tests don't type before the page is live.
  useEffect(() => formRef.current?.setAttribute("data-ready", "true"), []);

  // After adding a cost, clear the form for the next one (keep the date: receipts come in batches).
  useEffect(() => {
    if (!expense && result?.ok && formRef.current) {
      const date = (formRef.current.elements.namedItem("expense_date") as HTMLInputElement | null)?.value;
      formRef.current.reset();
      const d = formRef.current.elements.namedItem("expense_date") as HTMLInputElement | null;
      if (d && date) d.value = date;
      setAmount("");
      setPricing("cost");
      setTaxable(false);
    }
  }, [result, expense]);

  const charge = useMemo(() => {
    const a = Number(amount.replace(/[$,\s]/g, ""));
    if (!Number.isFinite(a) || a <= 0 || pricing === "none") return null;
    return billedAmount({ amount: a, markup_pct: pricing === "markup" ? Number(markup) || 0 : 0 });
  }, [amount, pricing, markup]);

  return (
    <form ref={formRef} action={action} className="space-y-3" data-testid="expense-form">
      <input type="hidden" name="project_id" value={projectId} />
      {expense && <input type="hidden" name="id" value={expense.id} />}

      <div>
        <label htmlFor="description">{m.whatWasIt}</label>
        <input id="description" name="description" required maxLength={500} defaultValue={expense?.description} placeholder={m.descriptionPlaceholder} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="min-w-0">
          <label htmlFor="vendor">{m.vendor}</label>
          <input id="vendor" name="vendor" maxLength={120} defaultValue={expense?.vendor ?? ""} placeholder={m.vendorPlaceholder} />
        </div>
        <div className="min-w-0">
          <label htmlFor="expense_date">{m.datePaid}</label>
          <input id="expense_date" name="expense_date" type="date" required defaultValue={expense?.expense_date ?? todayISO()} />
        </div>
      </div>
      <div>
        <label htmlFor="amount">{m.youPaid}</label>
        <input
          id="amount"
          name="amount"
          required
          inputMode="decimal"
          placeholder="0.00"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </div>

      <PricingChoice value={pricing} onChange={setPricing} />

      {pricing === "markup" && (
        <div>
          <label htmlFor="markup_pct">{m.markup}</label>
          <input
            id="markup_pct"
            name="markup_pct"
            type="number"
            inputMode="decimal"
            step="0.5"
            min="0"
            max="1000"
            value={markup}
            onChange={(e) => setMarkup(e.target.value)}
          />
        </div>
      )}
      {pricing !== "none" && (
        <label className="mb-0 flex items-center gap-2 text-sm">
          <input type="checkbox" name="taxable" className="shrink-0" style={CHECKBOX} checked={taxable} onChange={(e) => setTaxable(e.target.checked)} />
          {m.taxThis}
        </label>
      )}
      {charge !== null && (
        <p className="text-sm text-muted" data-testid="charge-preview">
          {m.customerWillSee} <span className="font-semibold text-foreground tabular-nums">{fmtMoney(charge)}</span>
          {taxable ? m.plusTax : ""}
        </p>
      )}

      <div>
        <label htmlFor="receipt">{m.receiptPhoto}</label>
        <input
          id="receipt"
          name="receipt"
          type="file"
          accept="image/*,application/pdf"
          onChange={async (e) => {
            const input = e.currentTarget;
            const file = input.files?.[0];
            if (!file) return;
            setResizing(true);
            try {
              const small = await shrinkImage(file);
              if (small !== file) {
                const dt = new DataTransfer();
                dt.items.add(small);
                input.files = dt.files;
              }
            } finally {
              setResizing(false);
            }
          }}
        />
        {expense?.receipt_path && <p className="mt-1 text-xs text-muted">{m.receiptSaved}</p>}
      </div>

      <FormMessage result={result} />
      <SubmitButton pendingText={resizing ? m.preparingPhoto : t.common.saving}>{expense ? m.save : m.add}</SubmitButton>
    </form>
  );
}
