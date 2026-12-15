import { getStore } from "@/lib/db";
import type { InvoiceWithDetails } from "@/lib/types";
import { fmtMoney } from "@/lib/money";
import type { Messages } from "@/i18n/messages";
import { getT } from "@/i18n/server";
import { matchCity, pct, waRatesFor, type WaLocation, type WaRateTable } from "./wa-rates";

/** The DOR table, but give up after `ms` so a slow DOR site never holds a page up. */
export async function waRatesQuick(dateISO: string, ms = 3000): Promise<WaRateTable | null> {
  return Promise.race([waRatesFor(dateISO), new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}

export type CityAnswer =
  | { kind: "saved"; invoice: InvoiceWithDetails; location: WaLocation }
  | { kind: "pick"; options: WaLocation[] }
  | { kind: "unknown"; suggestions: WaLocation[] }
  | { kind: "unreachable" };

/** Look up the city the contractor typed and, if it's one place, put its rate on the invoice. */
export async function answerWorkCity(contractorId: string, inv: InvoiceWithDetails, city: string): Promise<CityAnswer> {
  const table = await waRatesFor(inv.issue_date);
  if (!table) return { kind: "unreachable" };
  const m = matchCity(table, city);
  if (m.kind === "pick") return { kind: "pick", options: m.options };
  if (m.kind === "none") return { kind: "unknown", suggestions: m.suggestions };
  const invoice = await getStore().setInvoiceTaxLocation(contractorId, inv.id, {
    work_city: m.location.label,
    tax_location_code: m.location.code,
    tax_rate_source: "wa_dor",
    tax_rate: m.location.rate,
  });
  return { kind: "saved", invoice, location: m.location };
}

const same = (a: number, b: number) => Math.abs(a - b) < 1e-7;

/**
 * Before a draft invoice goes out: it must say where the work was done, and if its rate
 * came from DOR, the rate must still be DOR's rate for that place and the invoice date.
 * Returns why it can't go yet, or null when it's ready. If the rate changed, the invoice
 * is updated and the contractor is asked to look before sending again.
 * The message is in the contractor's language: pass `t`, or it's read from this request.
 */
export async function checkReadyToFinalize(contractorId: string, inv: InvoiceWithDetails, t?: Messages): Promise<string | null> {
  if (inv.status !== "draft") return null;
  if (!inv.work_city) return (t ?? (await getT())).invoices.jobCity.firstAnswerCity;
  if (inv.tax_rate_source !== "wa_dor" || !inv.tax_location_code) return null;
  const table = await waRatesFor(inv.issue_date);
  const loc = table?.locations.find((l) => l.code === inv.tax_location_code);
  if (!loc || same(loc.rate, inv.tax_rate)) return null; // DOR unreachable: keep the rate already saved
  const updated = await getStore().setInvoiceTaxLocation(contractorId, inv.id, {
    work_city: inv.work_city,
    tax_location_code: loc.code,
    tax_rate_source: "wa_dor",
    tax_rate: loc.rate,
  });
  return (t ?? (await getT())).invoices.jobCity.rateChanged(inv.work_city, pct(loc.rate), pct(inv.tax_rate), fmtMoney(updated.total));
}
