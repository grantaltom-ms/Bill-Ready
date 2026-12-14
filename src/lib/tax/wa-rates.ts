import { unzipEntries } from "./unzip";

/**
 * Washington sales tax by location, straight from the Department of Revenue (DOR).
 *
 * DOR publishes one "location codes and rates" table per quarter: every city, plus each
 * county's unincorporated area, with its combined state + local rate and a 4-digit location
 * code. We read the table for the quarter of the invoice date, so a rate change on Jan 1 or
 * Apr 1 is picked up without anyone updating the app.
 *
 * Test mode (BILLREADY_TEST_MODE=1) uses a small fixed table so tests never touch the network.
 */

export interface WaLocation {
  /** DOR's name, e.g. "RENTON" or "KING COUNTY" (= unincorporated King County). */
  name: string;
  /** DOR location code, e.g. "1725". Goes on the return. */
  code: string;
  /** Combined state + local rate, e.g. 0.102 for 10.2%. */
  rate: number;
  /** What the contractor sees and picks, e.g. "Renton" or "Unincorporated King County". */
  label: string;
}

export interface WaRateTable {
  quarter: string; // "2027Q1"
  effective: string; // "2027-01-01"
  expires: string; // "2027-03-31"
  locations: WaLocation[];
}

export const DOR_DATABASE_PAGE = "https://dor.wa.gov/taxes-rates/sales-use-tax-rates/downloadable-database";

// ---------- pure helpers (unit-tested)

/** "2026-12-14" → "2026Q4" */
export function quarterFor(iso: string): string {
  const y = iso.slice(0, 4);
  const m = Number(iso.slice(5, 7));
  return `${y}Q${Math.floor((m - 1) / 3) + 1}`;
}

function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

const titleCase = (s: string) =>
  s
    .toLowerCase()
    .replace(/(^|[\s\-/.(])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase())
    .replace(/\bMc([a-z])/g, (_, b: string) => "Mc" + b.toUpperCase());

/** How a DOR name reads in the city picker. A bare county name is the county's unincorporated area. */
export function labelFor(name: string): string {
  const t = titleCase(name.trim());
  return /^[A-Za-z' .-]+ County$/.test(t) ? `Unincorporated ${t}` : t;
}

const ymd = (s: string) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;

/**
 * DOR's CSV. Columns are read by position because DOR renames the date headers between quarters:
 * Name, Code, State, Local, RTA, Rate, Effective date (YYYYMMDD), Expiration date (YYYYMMDD).
 */
export function parseRatesCsv(text: string, quarter: string): WaRateTable {
  const lines = text
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .filter((l) => l.trim() !== "");
  const header = splitCsv(lines[0] ?? "").map((h) => h.toLowerCase());
  if (header[0] !== "name" || header[1] !== "code" || header[5] !== "rate") throw new Error("Unexpected DOR rate file layout");
  const rows = lines.slice(1).map(splitCsv);
  const locations: WaLocation[] = rows.map((r) => {
    const rate = Number(r[5]);
    if (!r[0] || !/^\d{4}$/.test(r[1]) || !(rate > 0 && rate < 0.2)) throw new Error(`Unexpected DOR rate row: ${r.slice(0, 6).join(",")}`);
    return { name: r[0], code: r[1], rate: Math.round(rate * 100_000) / 100_000, label: labelFor(r[0]) };
  });
  if (locations.length === 0) throw new Error("Empty DOR rate file");
  // Two locations with the same name (a city split across counties) get their code shown.
  const seen = new Map<string, number>();
  for (const l of locations) seen.set(l.label, (seen.get(l.label) ?? 0) + 1);
  for (const l of locations) if ((seen.get(l.label) ?? 0) > 1) l.label = `${l.label} (location ${l.code})`;
  const eff = rows[0][6] ?? "";
  const exp = rows[0][7] ?? "";
  return {
    quarter,
    effective: /^\d{8}$/.test(eff) ? ymd(eff) : "",
    expires: /^\d{8}$/.test(exp) ? ymd(exp) : "",
    locations: locations.sort((a, b) => a.label.localeCompare(b.label)),
  };
}

/** Rate-file links on DOR's downloadable-database page, keyed by quarter ("2027Q1" → URL). */
export function rateFileLinks(html: string, base = "https://dor.wa.gov"): Map<string, string> {
  const out = new Map<string, string>();
  const re = /href="([^"]*\/Rates_(\d{2})Q([1-4])\.zip)"/gi;
  for (const m of html.matchAll(re)) {
    const q = `20${m[2]}Q${m[3]}`;
    if (!out.has(q)) out.set(q, new URL(m[1], base).toString());
  }
  return out;
}

/** The quarter to use for an invoice date: its own, or the nearest one DOR has posted. */
export function pickQuarter(wanted: string, available: string[]): string | null {
  if (available.length === 0) return null;
  if (available.includes(wanted)) return wanted;
  const sorted = [...available].sort();
  const earlier = sorted.filter((q) => q < wanted);
  return earlier.length ? earlier[earlier.length - 1] : sorted[0];
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .trim()
    .replace(/,?\s*(wa|washington)\.?$/, "")
    .replace(/\s+/g, " ")
    .trim();

export type CityMatch =
  | { kind: "found"; location: WaLocation }
  | { kind: "pick"; options: WaLocation[] }
  | { kind: "none"; suggestions: WaLocation[] };

/** Match what the contractor typed ("renton", "Renton, WA", a picked label) to a DOR location. */
export function matchCity(table: WaRateTable, input: string): CityMatch {
  const q = norm(input);
  if (!q) return { kind: "none", suggestions: [] };
  const byLabel = table.locations.find((l) => norm(l.label) === q);
  if (byLabel) return { kind: "found", location: byLabel };
  const byName = table.locations.filter((l) => norm(l.name) === q || norm(labelFor(l.name)) === q);
  if (byName.length === 1) return { kind: "found", location: byName[0] };
  if (byName.length > 1) return { kind: "pick", options: byName };
  const county = table.locations.filter((l) => norm(l.label) === `unincorporated ${q}` || norm(l.label) === `unincorporated ${q} county`);
  if (county.length === 1) return { kind: "found", location: county[0] };
  return { kind: "none", suggestions: table.locations.filter((l) => norm(l.label).startsWith(q.slice(0, 3))).slice(0, 5) };
}

// ---------- fetching

const TEST_TABLE_CSV = [
  "Name,Code,State,Local,RTA,Rate,Effective Date,Expiration Date",
  "KING COUNTY,1700,0.065,0.036,0,0.101,20261001,20261231",
  "BOTHELL,1703,0.065,0.039,0,0.104,20261001,20261231",
  "RENTON,1725,0.065,0.037,0,0.102,20261001,20261231",
  "SEATTLE,1726,0.065,0.0385,0,0.1035,20261001,20261231",
  "TACOMA,2717,0.065,0.038,0,0.103,20261001,20261231",
  "BOTHELL,3115,0.065,0.041,0,0.106,20261001,20261231",
].join("\n");

declare global {
  var __billreadyTestRates: Map<string, number> | undefined;
}
// Shared through globalThis: route handlers and server actions can load separate copies of this module.
const testOverrides = (globalThis.__billreadyTestRates ??= new Map<string, number>());
/** Test mode only: pretend DOR changed a location's rate (exercises the re-check before sending). */
export function setTestRate(code: string, rate: number | null) {
  if (rate === null) testOverrides.delete(code);
  else testOverrides.set(code, rate);
}

const usesFixture = () => process.env.BILLREADY_TEST_MODE === "1" && process.env.VERCEL_ENV !== "production";

const cache = new Map<string, { at: number; table: Promise<WaRateTable> }>();
const TTL_MS = 6 * 60 * 60 * 1000;

async function download(quarter: string): Promise<WaRateTable> {
  const page = await fetch(DOR_DATABASE_PAGE, { headers: { "user-agent": "BillReady/1.0" }, signal: AbortSignal.timeout(10_000) });
  if (!page.ok) throw new Error(`DOR page returned ${page.status}`);
  const links = rateFileLinks(await page.text());
  const q = pickQuarter(quarter, [...links.keys()]);
  if (!q) throw new Error("No rate files listed on the DOR page");
  const zip = await fetch(links.get(q)!, { headers: { "user-agent": "BillReady/1.0" }, signal: AbortSignal.timeout(15_000) });
  if (!zip.ok) throw new Error(`DOR rate file returned ${zip.status}`);
  const csv = unzipEntries(new Uint8Array(await zip.arrayBuffer())).find((e) => e.name.toLowerCase().endsWith(".csv"));
  if (!csv) throw new Error("No CSV in the DOR rate file");
  return parseRatesCsv(new TextDecoder().decode(csv.data), q);
}

/**
 * The DOR table for an invoice date, or null if DOR can't be reached right now
 * (callers then let the contractor type the rate themselves).
 */
export async function waRatesFor(dateISO: string): Promise<WaRateTable | null> {
  const quarter = quarterFor(dateISO);
  if (usesFixture()) {
    const t = parseRatesCsv(TEST_TABLE_CSV, quarter);
    return { ...t, locations: t.locations.map((l) => (testOverrides.has(l.code) ? { ...l, rate: testOverrides.get(l.code)! } : l)) };
  }
  const hit = cache.get(quarter);
  if (hit && Date.now() - hit.at < TTL_MS) {
    try {
      return await hit.table;
    } catch {
      // fall through and try again
    }
  }
  const table = download(quarter);
  cache.set(quarter, { at: Date.now(), table });
  try {
    return await table;
  } catch (err) {
    cache.delete(quarter);
    console.error("WA DOR rate lookup failed", err);
    return null;
  }
}

/** Rate (as a %, e.g. 10.2) shown to people, without float noise. */
export const pct = (rate: number) => `${Math.round(rate * 100_000) / 1000}%`;
