"use client";

import { displayName, rowToCustomer, type CustomerRow } from "@/lib/invoice-import/merge";

const CHECKBOX = { width: 18, height: 18, padding: 0 } as const;

const DETAIL_FIELDS: { key: keyof CustomerRow & string; label: string; type?: string; max: number }[] = [
  { key: "company", label: "Company", max: 120 },
  { key: "email", label: "Email", type: "email", max: 200 },
  { key: "phone", label: "Phone", type: "tel", max: 40 },
  { key: "billing_address", label: "Billing address", max: 400 },
  { key: "service_address", label: "Job address", max: 400 },
];

/** The kept rows, ready for the hidden form field. */
export const keptCustomersJson = (rows: CustomerRow[]) =>
  JSON.stringify(rows.filter((r) => r.keep && !r.existing_name).map(rowToCustomer));

/**
 * Customers found on past invoices. Each can be unticked or edited; anyone already saved is
 * shown greyed out and skipped.
 */
export function FoundCustomers({ rows, onChange }: { rows: CustomerRow[]; onChange: (rows: CustomerRow[]) => void }) {
  if (rows.length === 0) return null;
  const update = (n: number, patch: Partial<CustomerRow>) => onChange(rows.map((r, i) => (i === n ? { ...r, ...patch } : r)));
  const newRows = rows.filter((r) => !r.existing_name);
  const kept = newRows.filter((r) => r.keep).length;
  const already = rows.length - newRows.length;

  return (
    <div className="space-y-2">
      <p className="text-sm text-muted" data-testid="found-summary">
        Found {rows.length} {rows.length === 1 ? "customer" : "customers"}
        {already > 0 && <>, {already} already in Bill Ready</>}. Untick anyone you don&apos;t want to add, or tap a name to fix details.
      </p>
      <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-card">
        {rows.map((r, n) => {
          const name = displayName(r) || "Unnamed customer";
          const summary = [r.company !== name ? r.company : "", r.email, r.phone, r.service_address || r.billing_address]
            .filter(Boolean)
            .join(" · ");
          return (
            <li
              key={n}
              className={`px-3 py-2 ${r.existing_name || !r.keep ? "opacity-60" : ""}`}
              data-testid="found-customer"
              data-existing={r.existing_name ? "true" : undefined}
            >
              <div className="flex items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-1 shrink-0"
                  style={CHECKBOX}
                  checked={r.keep && !r.existing_name}
                  disabled={!!r.existing_name}
                  aria-label={`Add ${name}`}
                  onChange={(e) => update(n, { keep: e.target.checked })}
                />
                <details className="min-w-0 flex-1">
                  <summary className="cursor-pointer list-none">
                    <span className="font-medium">{name}</span>
                    {r.invoices > 1 && <span className="text-xs text-muted"> · on {r.invoices} invoices</span>}
                    {r.existing_name ? (
                      <span className="block text-xs text-muted">Already in your customers, so it won&apos;t be added again</span>
                    ) : (
                      <span className="block truncate text-xs text-muted">{summary || "No contact details found"}</span>
                    )}
                  </summary>
                  {!r.existing_name && (
                    <div className="mt-2 space-y-2">
                      <div>
                        <label htmlFor={`found-${n}-name`}>Name</label>
                        <input id={`found-${n}-name`} value={r.name || r.company} maxLength={120} onChange={(e) => update(n, { name: e.target.value })} />
                      </div>
                      {DETAIL_FIELDS.map((f) => (
                        <div key={f.key}>
                          <label htmlFor={`found-${n}-${f.key}`}>{f.label}</label>
                          <input
                            id={`found-${n}-${f.key}`}
                            type={f.type ?? "text"}
                            value={String(r[f.key] ?? "")}
                            maxLength={f.max}
                            onChange={(e) => update(n, { [f.key]: e.target.value } as Partial<CustomerRow>)}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </details>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-muted" data-testid="found-kept">
        {kept === 0 ? "No customers will be added." : `${kept} ${kept === 1 ? "customer" : "customers"} will be added.`}
      </p>
    </div>
  );
}
