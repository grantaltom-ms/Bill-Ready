"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { addReceiptItemsAction, readReceiptAction, type ActionResult } from "@/app/actions";
import { FormMessage } from "@/components/forms";
import { PricingChoice, type Pricing } from "@/components/pricing-choice";
import { billedAmount } from "@/lib/expenses";
import { fmtMoney, todayISO } from "@/lib/money";
import type { ReceiptReading } from "@/lib/receipts/reader";
import { shrinkImage } from "@/lib/shrink-image";

const CHECKBOX = { width: 18, height: 18, padding: 0 } as const;

type Row = { keep: boolean; description: string; amount: string };

const toNum = (s: string) => {
  const n = Number(s.replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : NaN;
};

/**
 * Photo or PDF of a receipt → the items on it, tax spread in → untick what isn't for the job →
 * each kept item becomes a cost on this project, all pointing at the same receipt.
 */
export function ReceiptScan({ projectId, defaultMarkup = 15 }: { projectId: string; defaultMarkup?: number }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [reading, setReading] = useState<ReceiptReading | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [vendor, setVendor] = useState("");
  const [date, setDate] = useState(todayISO());
  const [pricing, setPricing] = useState<Pricing>("cost");
  const [markup, setMarkup] = useState(String(defaultMarkup));
  const [taxable, setTaxable] = useState(false);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [busy, setBusy] = useState<"reading" | "saving" | null>(null);
  const [, startTransition] = useTransition();
  useEffect(() => rootRef.current?.setAttribute("data-ready", "true"), []);

  const kept = rows.filter((r) => r.keep);
  const keptTotal = kept.reduce((sum, r) => sum + (toNum(r.amount) || 0), 0);
  const itemsTotal = rows.reduce((sum, r) => sum + (toNum(r.amount) || 0), 0);
  const mismatch = reading && reading.total > 0 && Math.abs(Math.round((itemsTotal - reading.total) * 100)) > 2;
  const markupPct = pricing === "markup" ? Number(markup) || 0 : 0;
  const charge =
    pricing === "none" || kept.length === 0
      ? null
      : kept.reduce((sum, r) => sum + billedAmount({ amount: toNum(r.amount) || 0, markup_pct: markupPct }), 0);

  function reset() {
    setFile(null);
    setReading(null);
    setRows([]);
    if (inputRef.current) inputRef.current.value = "";
  }

  async function onPick(picked: File | undefined) {
    if (!picked) return;
    setResult(null);
    setBusy("reading");
    try {
      const small = await shrinkImage(picked);
      const fd = new FormData();
      fd.set("project_id", projectId);
      fd.set("receipt", small);
      const res = await readReceiptAction(fd);
      if (!res.ok) {
        setResult(res);
        reset();
        return;
      }
      setFile(small);
      setReading(res.reading);
      setVendor(res.reading.vendor);
      if (res.reading.date) setDate(res.reading.date);
      setRows(res.reading.items.map((i) => ({ keep: true, description: i.description, amount: i.amount.toFixed(2) })));
    } catch {
      setResult({ ok: false, error: "Couldn't read that receipt. Check your connection and try again." });
      reset();
    } finally {
      setBusy(null);
    }
  }

  function save() {
    if (!file) return;
    const fd = new FormData();
    fd.set("project_id", projectId);
    fd.set("receipt", file);
    fd.set("vendor", vendor);
    fd.set("expense_date", date);
    fd.set("pricing", pricing);
    fd.set("markup_pct", markup);
    if (taxable) fd.set("taxable", "on");
    fd.set("items", JSON.stringify(kept.map((r) => ({ description: r.description, amount: r.amount.replace(/[$,\s]/g, "") }))));
    setBusy("saving");
    startTransition(async () => {
      try {
        const res = await addReceiptItemsAction(fd);
        setResult(res);
        if (res.ok) reset();
      } catch {
        setResult({ ok: false, error: "Couldn't save those costs. Check your connection and try again." });
      } finally {
        setBusy(null);
      }
    });
  }

  const update = (n: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, i) => (i === n ? { ...r, ...patch } : r)));

  return (
    <div ref={rootRef} className="space-y-3" data-testid="receipt-scan">
      {!reading && (
        <>
          <p className="text-sm text-muted">Take a photo or pick a PDF. Each item becomes a cost, with the tax spread in.</p>
          <label className={`btn-secondary w-full ${busy ? "pointer-events-none opacity-60" : "cursor-pointer"}`}>
            {busy === "reading" ? "Reading receipt…" : "Scan a receipt"}
            <input
              ref={inputRef}
              type="file"
              accept="image/*,application/pdf"
              className="hidden"
              style={{ display: "none" }}
              data-testid="receipt-scan-input"
              disabled={busy !== null}
              onChange={(e) => onPick(e.currentTarget.files?.[0])}
            />
          </label>
        </>
      )}

      {reading && (
        <>
          {reading.sample && (
            <p className="callout callout-warn text-sm">Demo: this shows a sample receipt, not the one you picked.</p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label htmlFor="scan-vendor">Where from</label>
              <input id="scan-vendor" value={vendor} maxLength={120} onChange={(e) => setVendor(e.target.value)} />
            </div>
            <div className="min-w-0">
              <label htmlFor="scan-date">Date paid</label>
              <input id="scan-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
          </div>

          <div>
            <p className="mb-1 text-sm font-medium">Items (tax included). Untick anything that isn&apos;t for this job.</p>
            <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-card">
              {rows.map((r, n) => (
                <li key={n} className={`flex items-center gap-2 px-3 py-2 ${r.keep ? "" : "opacity-50"}`} data-testid="scan-item">
                  <input
                    type="checkbox"
                    className="shrink-0"
                    style={CHECKBOX}
                    checked={r.keep}
                    aria-label={`Add ${r.description}`}
                    onChange={(e) => update(n, { keep: e.target.checked })}
                  />
                  <input
                    className="min-w-0 flex-1"
                    value={r.description}
                    aria-label="Item"
                    maxLength={500}
                    onChange={(e) => update(n, { description: e.target.value })}
                  />
                  <input
                    className="tabular-nums"
                    style={{ width: "6.5rem", flex: "none" }}
                    inputMode="decimal"
                    value={r.amount}
                    aria-label={`Amount for ${r.description}`}
                    onChange={(e) => update(n, { amount: e.target.value })}
                  />
                </li>
              ))}
            </ul>
            <p className="mt-1 text-sm text-muted" data-testid="scan-total">
              Adding {kept.length} of {rows.length} items:{" "}
              <span className="font-semibold text-foreground tabular-nums">{fmtMoney(keptTotal)}</span>
              {reading.total > 0 && <> of the {fmtMoney(reading.total)} receipt</>}
            </p>
            {mismatch && (
              <p className="callout callout-warn mt-2 text-sm">
                The items add up to {fmtMoney(itemsTotal)}, but the receipt total is {fmtMoney(reading.total)}. Check the amounts.
              </p>
            )}
          </div>

          <PricingChoice value={pricing} onChange={setPricing} />
          {pricing === "markup" && (
            <div>
              <label htmlFor="scan-markup">Markup %</label>
              <input
                id="scan-markup"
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
              <input type="checkbox" className="shrink-0" style={CHECKBOX} checked={taxable} onChange={(e) => setTaxable(e.target.checked)} />
              Charge sales tax on these
            </label>
          )}
          {charge !== null && (
            <p className="text-sm text-muted">
              Customer will see <span className="font-semibold text-foreground tabular-nums">{fmtMoney(charge)}</span>
              {taxable ? " plus tax" : ""}
            </p>
          )}
        </>
      )}

      <FormMessage result={result} />

      {reading && (
        <div className="grid grid-cols-2 gap-3">
          <button type="button" className="btn-secondary" onClick={reset} disabled={busy !== null}>
            Cancel
          </button>
          <button type="button" className="btn-primary" onClick={save} disabled={busy !== null || kept.length === 0}>
            {busy === "saving" ? "Adding…" : `Add ${kept.length} ${kept.length === 1 ? "cost" : "costs"}`}
          </button>
        </div>
      )}
    </div>
  );
}
