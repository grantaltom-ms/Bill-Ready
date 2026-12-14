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
  const ts = t.setup;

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
        <span className="text-xs font-normal text-evergreen">{ts.fromInvoices}</span>
      </>
    ) : null;

  return (
    <div className="mx-auto w-full max-w-sm space-y-6" data-testid="setup-walkthrough">
      <div>
        <h1 className="text-2xl font-medium">{ts.title}</h1>
        <p className="mt-1 text-sm text-muted">{ts.intro}</p>
      </div>

      <section className="space-y-2">
        <h2 className="text-lg font-medium">{t.common.language.setupHeading}</h2>
        <p className="text-sm text-muted">{t.common.language.setupHint}</p>
        <LanguageChoice />
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-medium">{ts.step1Heading}</h2>
        <p className="text-sm text-muted">{ts.step1Body}</p>
        <PastInvoiceUpload onRead={onRead} readCount={readings.length} />
        {sample && <p className="callout callout-warn text-sm">{ts.sample}</p>}
      </section>

      <form action={action} className="space-y-6">
        <section className="space-y-4">
          <h2 className="text-lg font-medium">{ts.step2Heading}</h2>
          <p className="-mt-3 text-sm text-muted">{ts.step2Hint}</p>
          <div>
            <label htmlFor="business_name">
              {ts.businessName}
              {hint("business_name")}
            </label>
            <input id="business_name" name="business_name" required placeholder={ts.businessNamePlaceholder} value={business.business_name} onChange={set("business_name")} />
          </div>
          <div>
            <label htmlFor="email">
              {ts.businessEmail}
              {hint("email")}
            </label>
            <input id="email" name="email" type="email" placeholder={ts.businessEmailPlaceholder} value={business.email} onChange={set("email")} />
          </div>
          <div>
            <label htmlFor="phone">
              {ts.phone}
              {hint("phone")}
            </label>
            <input id="phone" name="phone" type="tel" placeholder={ts.phonePlaceholder} value={business.phone} onChange={set("phone")} />
          </div>
          <div>
            <label htmlFor="address">
              {ts.address}
              {hint("address")}
            </label>
            <textarea id="address" name="address" rows={2} placeholder={ts.addressPlaceholder} value={business.address} onChange={set("address")} />
          </div>
        </section>

        {rows.length > 0 && (
          <section className="space-y-2">
            <h2 className="text-lg font-medium">{ts.step3Heading}</h2>
            <FoundCustomers rows={rows} onChange={setRows} />
          </section>
        )}

        <input type="hidden" name="customers" value={keptCustomersJson(rows)} />
        <FormMessage result={result} />
        <SubmitButton>{ts.continue}</SubmitButton>
      </form>
    </div>
  );
}
