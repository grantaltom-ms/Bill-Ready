"use client";

import { useT } from "@/i18n/client";

export type Pricing = "cost" | "markup" | "none";

/** At cost / with markup / don't bill. Sets a hidden "pricing" field for the form. */
export function PricingChoice({ value, onChange }: { value: Pricing; onChange: (p: Pricing) => void }) {
  const m = useT().projects.pricing;
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium">{m.legend}</legend>
      <input type="hidden" name="pricing" value={value} />
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            ["cost", m.atCost],
            ["markup", m.withMarkup],
            ["none", m.dontBill],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            type="button"
            aria-pressed={value === v}
            onClick={() => onChange(v)}
            className={`min-w-0 rounded border px-2 py-2 text-center text-sm ${
              value === v ? "border-evergreen bg-accent-soft font-semibold text-evergreen" : "border-line text-muted"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
