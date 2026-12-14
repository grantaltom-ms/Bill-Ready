import type { FoundBusiness, FoundCustomerFields, PastInvoiceReading } from "./reader";

/**
 * Pure helpers that turn several invoice readings into one set of business details and one list
 * of customers, with repeats folded together and people already in Bill Ready marked.
 */

/** One customer row the contractor reviews before anything is saved. */
export interface CustomerRow extends FoundCustomerFields {
  /** Ticked = will be added. */
  keep: boolean;
  /** How many uploaded invoices this customer was on. */
  invoices: number;
  /** Set when this person is already one of the contractor's customers; never re-added. */
  existing_name: string | null;
}

/** The bits of a saved customer needed to spot a repeat. */
export interface KnownCustomer {
  display_name: string;
  company?: string | null;
  email?: string | null;
  phone?: string | null;
}

const BUSINESS_SUFFIX = /\b(llc|l\.l\.c|inc|incorporated|co|company|corp|corporation|ltd|pllc)\.?$/;

export function normName(s: string | null | undefined): string {
  let n = (s ?? "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  for (let i = 0; i < 2; i++) n = n.replace(BUSINESS_SUFFIX, "").trim();
  return n.length >= 3 ? n : "";
}

export const normEmail = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

export function normPhone(s: string | null | undefined): string {
  const d = (s ?? "").replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : "";
}

/** The name the customer list shows: the person if given, else the company. */
export const displayName = (c: Pick<FoundCustomerFields, "name" | "company">) => (c.name || c.company).trim();

/**
 * Same customer? Same email is a match. Different emails never are. Without two emails to compare,
 * the same name (person or company) or the same phone number is a match.
 */
export function sameCustomer(a: KnownCustomer, b: KnownCustomer): boolean {
  const ea = normEmail(a.email);
  const eb = normEmail(b.email);
  if (ea && eb) return ea === eb;
  const names = (c: KnownCustomer) => [normName(c.display_name), normName(c.company)].filter(Boolean);
  const nb = names(b);
  if (names(a).some((n) => nb.includes(n))) return true;
  const pa = normPhone(a.phone);
  return !!pa && pa === normPhone(b.phone);
}

const asKnown = (c: FoundCustomerFields): KnownCustomer => ({
  display_name: displayName(c),
  company: c.company,
  email: c.email,
  phone: c.phone,
});

/** Is this "customer" really the contractor's own business (a misread from/to)? */
function isOwnBusiness(c: FoundCustomerFields, business: FoundBusiness): boolean {
  const own = normName(business.name);
  if (own && (normName(c.name) === own || normName(c.company) === own)) return true;
  const ownEmail = normEmail(business.email);
  return !!ownEmail && normEmail(c.email) === ownEmail;
}

const FIELDS = ["name", "company", "email", "phone", "billing_address", "service_address"] as const;

/** Fill blanks in a row from a new reading. Never overwrites what's there (it may be the contractor's edit). */
function fillBlanks(row: CustomerRow, c: FoundCustomerFields) {
  for (const f of FIELDS) if (!row[f].trim() && c[f]) row[f] = c[f];
}

/**
 * Fold new readings into the rows the contractor is reviewing.
 * - A customer already in the list: blanks filled in, invoice count goes up.
 * - A customer already saved in Bill Ready: shown once, unticked, marked as existing.
 * - Anyone else: a new ticked row.
 * Returns new rows; the old array is left alone.
 */
export function mergeCustomers(rows: CustomerRow[], readings: PastInvoiceReading[], existing: KnownCustomer[]): CustomerRow[] {
  const out = rows.map((r) => ({ ...r }));
  for (const reading of readings) {
    for (const c of reading.customers) {
      if (!displayName(c) || isOwnBusiness(c, reading.business)) continue;
      const known = asKnown(c);
      const row = out.find((r) => sameCustomer(asKnown(r), known));
      if (row) {
        fillBlanks(row, c);
        row.invoices += 1;
        continue;
      }
      const saved = existing.find((e) => sameCustomer(e, known));
      out.push({ ...c, keep: !saved, invoices: 1, existing_name: saved ? saved.display_name : null });
    }
  }
  return out;
}

/** The value seen most often (ties go to the first seen), ignoring blanks and case/spacing. */
function mostCommon(values: string[]): string {
  const counts = new Map<string, { value: string; n: number }>();
  for (const v of values) {
    const t = v.trim();
    if (!t) continue;
    const k = t.toLowerCase().replace(/[^a-z0-9@]+/g, "");
    const hit = counts.get(k);
    if (hit) hit.n += 1;
    else counts.set(k, { value: t, n: 1 });
  }
  let best = { value: "", n: 0 };
  for (const c of counts.values()) if (c.n > best.n) best = c;
  return best.value;
}

/** The contractor's own details, field by field, as most of their invoices show them. */
export function pickBusiness(readings: PastInvoiceReading[]): FoundBusiness {
  return {
    name: mostCommon(readings.map((r) => r.business.name)),
    email: mostCommon(readings.map((r) => r.business.email)),
    phone: mostCommon(readings.map((r) => r.business.phone)),
    address: mostCommon(readings.map((r) => r.business.address)),
  };
}

/** What gets sent to the server for a kept row. */
export function rowToCustomer(r: CustomerRow) {
  const company = r.company.trim();
  const name = displayName(r);
  return {
    display_name: name,
    company: company && company !== name ? company : "",
    email: r.email.trim(),
    phone: r.phone.trim(),
    billing_address: r.billing_address.trim(),
    service_address: r.service_address.trim(),
  };
}
