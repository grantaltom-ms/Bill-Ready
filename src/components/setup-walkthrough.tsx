"use client";

import { useActionState, useState } from "react";
import { finishSetupAction } from "@/app/setup-actions";
import type { ActionResult } from "@/app/actions";
import { FormMessage, SubmitButton } from "@/components/forms";
import { FoundCustomers, keptCustomersJson } from "@/components/found-customers";
import { PastInvoiceUpload } from "@/components/past-invoice-upload";
import { LanguageChoice } from "@/components/language-choice";
import { useT } from "@/i18n/client";
import { mergeCustomers, pickBusiness, type CustomerRow } from "@/lib/invoice-import/merge";
import type { FoundBusiness, PastInvoiceReading } from "@/lib/invoice-import/reader";

type Business = { business_name: string; email: string; phone: string; address: string };

/**
 * First-time setup in three steps on one page: (1) optionally upload a few past invoices,
 * (2) check the business details they filled in, (3) pick which customers to add.
 * Nothing is saved until Continue.
 */
export function SetupWalkthrough() {
  const [result, action] = useActionState<ActionResult | null, FormData>(finishSetupAction, null);
  const [readings, setReadings] = useState<PastInvoiceReading[]>([]);
  const [rows, setRows] = useState<CustomerRow[]>([]);
  const [business, setBusiness] = useState<Business>({ business_name: "", email: "", phone: "", address: "" });
  const [found, setFound] = useState<FoundBusiness | null>(null);
  const t = useT();

  function onRead(more: PastInvoiceReading[]) {
    const all = [...readings, ...more];
    setReadings(all);
    setRows((rs) => mergeCustomers(rs, more, []));
    // Fill only blank fields, so nothing the contractor typed is overwritten.
    const picked = pickBusiness(all);
    setFound(picked);
    setBusiness((b) => ({
      business_name: b.business_name.trim() ? b.business_name : picked.name,
      email: b.email.trim() ? b.email : picked.email,
      phone: b.phone.trim() ? b.phone : picked.phone,
      address: b.address.trim() ? b.address : picked.address,
    }));
  }

  const sample = readings.some((r) => r.sample);
  const set = (k: keyof Business) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setBusiness((b) => ({ ...b, [k]: e.target.value }));
  const foundValue = (k: keyof Business) => (found ? (k === "business_name" ? found.name : found[k]) : "");
  const hint = (k: keyof Business) =>
    business[k] && business[k] === foundValue(k) ? (
      <>
        {" "}
        <span className="text-xs font-normal text-evergreen">· from your invoices</span>
      </>
    ) : null;

  return (
    <div className="mx-auto w-full max-w-sm space-y-6" data-testid="setup-walkthrough">
      <div>
        <h1 className="text-2xl font-medium">Set up your business</h1>
        <p className="mt-1 text-sm text-muted">Three quick steps. You can change any of this later.</p>
      </div>

      <section className="space-y-2">
        <h2 className="text-lg font-medium">{t.common.language.setupHeading}</h2>
        <p className="text-sm text-muted">{t.common.language.setupHint}</p>
        <LanguageChoice />
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-medium">1. Start from your old invoices</h2>
        <p className="text-sm text-muted">
          Optional. Upload a few invoices you&apos;ve sent before, as photos or PDFs. Bill Ready reads your business details and your
          customers from them, so you don&apos;t have to type them. Or skip this and fill in step 2 yourself.
        </p>
        <PastInvoiceUpload onRead={onRead} readCount={readings.length} />
        {sample && (
          <p className="callout callout-warn text-sm">Demo: this shows sample invoices, not the ones you picked.</p>
        )}
      </section>

      <form action={action} className="space-y-6">
        <section className="space-y-4">
          <h2 className="text-lg font-medium">2. Your business</h2>
          <p className="-mt-3 text-sm text-muted">This is what shows on your invoices.</p>
          <div>
            <label htmlFor="business_name">Business name{hint("business_name")}</label>
            <input id="business_name" name="business_name" required placeholder="Henderson Plumbing LLC" value={business.business_name} onChange={set("business_name")} />
          </div>
          <div>
            <label htmlFor="email">Business email{hint("email")}</label>
            <input id="email" name="email" type="email" placeholder="office@hendersonplumbing.com" value={business.email} onChange={set("email")} />
          </div>
          <div>
            <label htmlFor="phone">Phone{hint("phone")}</label>
            <input id="phone" name="phone" type="tel" placeholder="(206) 555-0100" value={business.phone} onChange={set("phone")} />
          </div>
          <div>
            <label htmlFor="address">Address{hint("address")}</label>
            <textarea id="address" name="address" rows={2} placeholder="123 Main St, Seattle, WA 98101" value={business.address} onChange={set("address")} />
          </div>
        </section>

        {rows.length > 0 && (
          <section className="space-y-2">
            <h2 className="text-lg font-medium">3. Your customers</h2>
            <FoundCustomers rows={rows} onChange={setRows} />
          </section>
        )}

        <input type="hidden" name="customers" value={keptCustomersJson(rows)} />
        <FormMessage result={result} />
        <SubmitButton>Continue</SubmitButton>
      </form>
    </div>
  );
}
