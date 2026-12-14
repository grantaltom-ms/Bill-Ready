"use client";

import { useActionState, useState } from "react";
import { setWorkCityAction, type WorkCityResult } from "@/app/actions";
import { SubmitButton } from "@/components/forms";
import type { InvoiceWithDetails } from "@/lib/types";

/**
 * The question asked before a draft invoice can go out: what city was the work done in?
 * The answer sets the invoice's sales tax from Washington DOR's rate for that place.
 */
export function JobCity({ invoice, cities }: { invoice: InvoiceWithDetails; cities: string[] }) {
  const [result, dispatch] = useActionState<WorkCityResult | null, FormData>(setWorkCityAction, null);
  const [editing, setEditing] = useState(false);
  const [seen, setSeen] = useState<WorkCityResult | null>(null);
  // Controlled, so what the contractor typed stays put after a lookup that needs more from them
  // (React resets uncontrolled fields when a form action finishes).
  const [city, setCity] = useState(invoice.work_city ?? "");
  const [manualRate, setManualRate] = useState("");
  const justSaved = !!result?.ok && result !== seen;
  const showForm = !invoice.work_city || (editing && !justSaved);
  const rate = `${Math.round(invoice.tax_rate * 100_000) / 1000}%`;

  return (
    <section className="card space-y-3" data-testid="job-city">
      <h2 className="font-medium">Where was the work done?</h2>

      {!showForm && invoice.work_city && (
        <div className="flex items-start justify-between gap-3">
          <p className="text-sm" data-testid="job-city-answer">
            {invoice.work_city} · {rate} sales tax
            <span className="block text-xs text-muted">
              {invoice.tax_rate_source === "wa_dor"
                ? `Washington DOR rate, location ${invoice.tax_location_code}. Checked again when you send.`
                : "Rate entered by you."}
            </span>
          </p>
          <button
            type="button"
            className="btn-secondary shrink-0"
            onClick={() => {
              setSeen(result);
              setCity(invoice.work_city ?? "");
              setManualRate("");
              setEditing(true);
            }}
          >
            Change
          </button>
        </div>
      )}
      {!showForm && justSaved && result.ok && (
        <p role="status" className="callout">
          {result.message}
        </p>
      )}

      {showForm && (
        <>
          <p className="text-sm text-muted">Sales tax depends on the city. Answer this before you send the invoice.</p>
          <form action={dispatch} className="space-y-3">
            <input type="hidden" name="invoice_id" value={invoice.id} />
            <div>
              <label htmlFor="work_city">City</label>
              <input
                id="work_city"
                name="city"
                list="wa-tax-cities"
                autoComplete="off"
                placeholder="e.g. Renton"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                required
              />
              {cities.length > 0 && (
                <datalist id="wa-tax-cities">
                  {cities.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              )}
            </div>
            {result && !result.ok && result.askRate && (
              <div>
                <label htmlFor="manual_rate">Tax rate for this city (%)</label>
                <input
                  id="manual_rate"
                  name="manual_rate"
                  type="number"
                  step="0.001"
                  min="0"
                  max="20"
                  inputMode="decimal"
                  placeholder="e.g. 10.35"
                  value={manualRate}
                  onChange={(e) => setManualRate(e.target.value)}
                />
                <p className="mt-1 text-xs text-muted">Leave blank to look the city up again.</p>
              </div>
            )}
            <SubmitButton pendingText="Looking up the rate…">Save city</SubmitButton>
          </form>
          {result && !result.ok && (
            <p role="alert" className="callout callout-error">
              {result.error}
            </p>
          )}
          {result && !result.ok && result.options && result.options.length > 0 && (
            <ul className="space-y-2" data-testid="job-city-options">
              {result.options.map((o) => (
                <li key={o.label}>
                  <form action={dispatch}>
                    <input type="hidden" name="invoice_id" value={invoice.id} />
                    <input type="hidden" name="city" value={o.label} />
                    <SubmitButton className="btn-secondary w-full" pendingText="Saving…">
                      {o.label} · {o.rate}
                    </SubmitButton>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
