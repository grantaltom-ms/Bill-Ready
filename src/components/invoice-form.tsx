"use client";

import Link from "next/link";
import { useActionState, useMemo, useState } from "react";
import { saveInvoiceAction, type ActionResult } from "@/app/actions";
import { FormMessage, SubmitButton } from "@/components/forms";
import { VoiceInvoice, type VoiceResult } from "@/components/voice-invoice";
import { computeTotals, fmtMoney } from "@/lib/money";
import { useT } from "@/i18n/client";
import type { Customer, InvoiceWithDetails, NewLine, Project } from "@/lib/types";

interface LineState {
  key: number;
  description: string;
  quantity: string;
  rate: string;
  taxable: boolean;
  /** Set when the line was pulled in from a project cost. */
  expense_id: string | null;
}

const blankLine = (key: number): LineState => ({ key, description: "", quantity: "1", rate: "", taxable: false, expense_id: null });

export function InvoiceForm({
  customers,
  projects = [],
  invoice,
  defaults,
  extraLines = [],
}: {
  customers: Customer[];
  projects?: Project[];
  invoice?: InvoiceWithDetails;
  defaults: { customer_id: string; project_id?: string; issue_date: string; due_date: string; tax_rate_pct: number };
  /** Lines to add on open, e.g. project costs the contractor chose to bill. */
  extraLines?: NewLine[];
}) {
  const t = useT();
  const m = t.invoices.form;
  const [result, action] = useActionState<ActionResult | null, FormData>(saveInvoiceAction, null);
  const [lines, setLines] = useState<LineState[]>(() => {
    const existing: LineState[] = (invoice?.lines ?? []).map((l, i) => ({
      key: i,
      description: l.description,
      quantity: String(l.quantity),
      rate: String(l.rate),
      taxable: l.taxable,
      expense_id: l.expense_id ?? null,
    }));
    const added: LineState[] = extraLines
      .filter((x) => !x.expense_id || !existing.some((e) => e.expense_id === x.expense_id))
      .map((l, i) => ({
        key: existing.length + i,
        description: l.description,
        quantity: String(l.quantity),
        rate: String(l.rate),
        taxable: l.taxable,
        expense_id: l.expense_id ?? null,
      }));
    const all = [...existing, ...added];
    return all.length ? all : [blankLine(0)];
  });
  const [taxPct, setTaxPct] = useState(String(invoice ? Math.round(invoice.tax_rate * 100_000) / 1000 : defaults.tax_rate_pct));
  const [customerId, setCustomerId] = useState(invoice?.customer_id ?? defaults.customer_id);
  const [projectId, setProjectId] = useState(invoice?.project_id ?? defaults.project_id ?? "");
  const customerProjects = projects.filter((p) => p.customer_id === customerId);
  const [notes, setNotes] = useState(invoice?.notes ?? "");
  const [voice, setVoice] = useState<VoiceResult | null>(null);

  /** Fill the form from a voice draft. The contractor still reviews and saves it. */
  const applyDraft = (result: VoiceResult) => {
    const d = result.draft;
    setVoice(result);
    setCustomerId(d.customer_id ?? "");
    if (d.lines.length) {
      setLines(
        d.lines.map((l, i) => ({
          key: Date.now() + i,
          description: l.description,
          quantity: String(l.quantity),
          rate: l.rate ? String(l.rate) : "",
          taxable: l.taxable,
          expense_id: null,
        })),
      );
    }
    if (d.notes) setNotes(d.notes);
  };

  const totals = useMemo(
    () =>
      computeTotals({
        lines: lines.map((l) => ({ quantity: Number(l.quantity) || 0, rate: Number(l.rate) || 0, taxable: l.taxable })),
        taxRate: (Number(taxPct) || 0) / 100,
      }),
    [lines, taxPct],
  );

  const update = (key: number, patch: Partial<LineState>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const addLine = () => setLines((ls) => [...ls, blankLine(Date.now())]);
  const removeLine = (key: number) => setLines((ls) => (ls.length > 1 ? ls.filter((l) => l.key !== key) : [blankLine(Date.now())]));

  return (
    <form action={action} className="space-y-5">
      {invoice && <input type="hidden" name="id" value={invoice.id} />}

      {!invoice && (
        <div className="space-y-3">
          <VoiceInvoice onDraft={applyDraft} />
          {voice && (
            <div className="card space-y-2 text-sm" data-testid="voice-draft">
              <p className="font-semibold">{m.voiceDrafted}</p>
              {voice.draft.warnings.length > 0 && (
                <ul className="list-inside list-disc text-danger">
                  {voice.draft.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              )}
              <details>
                <summary className="cursor-pointer text-muted">{m.whatIHeard}</summary>
                <p className="mt-1 whitespace-pre-wrap text-muted">{voice.transcript}</p>
              </details>
            </div>
          )}
        </div>
      )}

      <div>
        <label htmlFor="customer_id">{m.customer}</label>
        <div className="flex gap-2">
          <select
            id="customer_id"
            name="customer_id"
            required
            value={customerId}
            onChange={(e) => {
              setCustomerId(e.target.value);
              if (!projects.some((p) => p.id === projectId && p.customer_id === e.target.value)) setProjectId("");
            }}
          >
            <option value="">{m.chooseCustomer}</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.display_name}
                {c.company ? ` — ${c.company}` : ""}
              </option>
            ))}
          </select>
          <Link href="/customers/new?next=/invoices/new" className="btn-secondary shrink-0 px-3" aria-label={m.addCustomer}>
            +
          </Link>
        </div>
      </div>

      {customerProjects.length > 0 ? (
        <div>
          <label htmlFor="project_id">{m.project}</label>
          <select id="project_id" name="project_id" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">{m.noProject}</option>
            {customerProjects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <input type="hidden" name="project_id" value="" />
      )}

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="issue_date">{m.invoiceDate}</label>
          <input id="issue_date" name="issue_date" type="date" required defaultValue={invoice?.issue_date ?? defaults.issue_date} />
        </div>
        <div>
          <label htmlFor="due_date">{m.dueDate}</label>
          <input id="due_date" name="due_date" type="date" required defaultValue={invoice?.due_date ?? defaults.due_date} />
        </div>
      </div>

      <fieldset className="space-y-3">
        <legend className="mb-1 text-sm font-medium text-muted">{m.lineItems}</legend>
        {lines.map((l, i) => (
          <div key={l.key} className="card space-y-2" data-testid="line-item">
            <input type="hidden" name="line_expense_id" value={l.expense_id ?? ""} />
            {l.expense_id && (
              <p className="text-xs font-medium text-accent" data-testid="line-from-cost">
                {m.fromCost}
              </p>
            )}
            <input
              name="line_description"
              aria-label={m.lineDescription(i + 1)}
              placeholder={m.descriptionPlaceholder}
              value={l.description}
              onChange={(e) => update(l.key, { description: e.target.value })}
            />
            <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
              <div>
                <label className="text-xs">{m.qty}</label>
                <input
                  name="line_quantity"
                  aria-label={m.lineQuantity(i + 1)}
                  type="number"
                  inputMode="decimal"
                  step="0.25"
                  min="0"
                  value={l.quantity}
                  onChange={(e) => update(l.key, { quantity: e.target.value })}
                />
              </div>
              <div>
                <label className="text-xs">{m.rate}</label>
                <input
                  name="line_rate"
                  aria-label={m.lineRate(i + 1)}
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  placeholder="0.00"
                  value={l.rate}
                  onChange={(e) => update(l.key, { rate: e.target.value })}
                />
              </div>
              <div className="pb-2 text-right font-semibold tabular-nums">{fmtMoney(totals.amounts[i] ?? 0)}</div>
            </div>
            <div className="flex items-center justify-between">
              <label className="mb-0 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="line_taxable"
                  value={String(i)}
                  className="h-4 w-4"
                  checked={l.taxable}
                  onChange={(e) => update(l.key, { taxable: e.target.checked })}
                />
                {m.taxable}
              </label>
              <button type="button" onClick={() => removeLine(l.key)} className="text-sm text-muted" aria-label={m.removeLine(i + 1)}>
                {m.remove}
              </button>
            </div>
          </div>
        ))}
        <button type="button" onClick={addLine} className="btn-secondary w-full">
          {m.addLine}
        </button>
      </fieldset>

      <div className="card space-y-2 text-sm">
        <Row label={m.subtotal} value={fmtMoney(totals.subtotal)} />
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="tax_rate" className="mb-0 flex items-center gap-2 text-sm">
            {m.salesTax}
            <input
              id="tax_rate"
              name="tax_rate"
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              className="w-20 py-1"
              value={taxPct}
              onChange={(e) => setTaxPct(e.target.value)}
            />
            %
          </label>
          <span className="tabular-nums">{fmtMoney(totals.tax_amount)}</span>
        </div>
        <Row label={m.total} value={fmtMoney(totals.total)} bold />
      </div>

      <div>
        <label htmlFor="notes">{m.notes}</label>
        <textarea id="notes" name="notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={m.notesPlaceholder} />
      </div>

      <FormMessage result={result} />
      <SubmitButton>{invoice ? m.saveChanges : m.saveInvoice}</SubmitButton>
    </form>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between ${bold ? "text-base font-bold" : ""}`}>
      <span>{label}</span>
      <span className="tabular-nums" data-testid={bold ? "total" : undefined}>
        {value}
      </span>
    </div>
  );
}
