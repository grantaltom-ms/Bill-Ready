"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { saveExpenseAction, type ActionResult } from "@/app/actions";
import { FormMessage, SubmitButton } from "@/components/forms";
import { billedAmount } from "@/lib/expenses";
import { fmtMoney, todayISO } from "@/lib/money";
import type { Expense } from "@/lib/types";

type Pricing = "cost" | "markup" | "none";

/** The global input style makes every input full width; a checkbox needs its own size. */
const CHECKBOX = { width: 18, height: 18, padding: 0 } as const;

const pricingOf = (e?: Expense): Pricing => (!e ? "cost" : !e.billable ? "none" : e.markup_pct > 0 ? "markup" : "cost");

/**
 * Add or edit one project cost. New costs default to "bill at cost", the safest choice;
 * the contractor picks a markup or "don't bill" per cost.
 */
export function ExpenseForm({ projectId, expense, defaultMarkup = 15 }: { projectId: string; expense?: Expense; defaultMarkup?: number }) {
  const [result, action] = useActionState<ActionResult | null, FormData>(saveExpenseAction, null);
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
        <label htmlFor="description">What was it?</label>
        <input id="description" name="description" required maxLength={500} defaultValue={expense?.description} placeholder="Tile and grout" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="min-w-0">
          <label htmlFor="vendor">Where from</label>
          <input id="vendor" name="vendor" maxLength={120} defaultValue={expense?.vendor ?? ""} placeholder="Home Depot" />
        </div>
        <div className="min-w-0">
          <label htmlFor="expense_date">Date paid</label>
          <input id="expense_date" name="expense_date" type="date" required defaultValue={expense?.expense_date ?? todayISO()} />
        </div>
      </div>
      <div>
        <label htmlFor="amount">You paid</label>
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

      <fieldset>
        <legend className="mb-1 text-sm font-medium">Bill the customer</legend>
        <input type="hidden" name="pricing" value={pricing} />
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ["cost", "At cost"],
              ["markup", "With markup"],
              ["none", "Don't bill"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={pricing === value}
              onClick={() => setPricing(value)}
              className={`min-w-0 rounded border px-2 py-2 text-center text-sm ${
                pricing === value ? "border-evergreen bg-accent-soft font-semibold text-evergreen" : "border-line text-muted"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </fieldset>

      {pricing === "markup" && (
        <div>
          <label htmlFor="markup_pct">Markup %</label>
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
          Charge sales tax on this
        </label>
      )}
      {charge !== null && (
        <p className="text-sm text-muted" data-testid="charge-preview">
          Customer will see <span className="font-semibold text-foreground tabular-nums">{fmtMoney(charge)}</span>
          {taxable ? " plus tax" : ""}
        </p>
      )}

      <div>
        <label htmlFor="receipt">Receipt photo (optional)</label>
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
        {expense?.receipt_path && <p className="mt-1 text-xs text-muted">A receipt is saved. Adding a new one replaces it.</p>}
      </div>

      <FormMessage result={result} />
      <SubmitButton pendingText={resizing ? "Preparing photo…" : "Saving…"}>{expense ? "Save cost" : "Add cost"}</SubmitButton>
    </form>
  );
}

/** Phone photos are often 5–10 MB. Shrink to about 2000px wide JPEG so uploads stay small. */
async function shrinkImage(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1_500_000) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}
