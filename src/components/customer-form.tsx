"use client";

import { useActionState } from "react";
import { saveCustomerAction, type ActionResult } from "@/app/actions";
import { FormMessage, SubmitButton } from "@/components/forms";
import type { Customer } from "@/lib/types";
import { useT } from "@/i18n/client";

export function CustomerForm({ customer, next }: { customer?: Customer; next?: string }) {
  const [result, action] = useActionState<ActionResult | null, FormData>(saveCustomerAction, null);
  const c = customer;
  const t = useT();
  const f = t.customers.form;
  return (
    <form action={action} className="space-y-4">
      {c && <input type="hidden" name="id" value={c.id} />}
      {next && <input type="hidden" name="next" value={next} />}
      <div>
        <label htmlFor="display_name">{f.name}</label>
        <input id="display_name" name="display_name" required defaultValue={c?.display_name} placeholder={f.namePlaceholder} autoFocus />
      </div>
      <div>
        <label htmlFor="company">{f.company}</label>
        <input id="company" name="company" defaultValue={c?.company ?? ""} placeholder={f.companyPlaceholder} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="email">{f.email}</label>
          <input id="email" name="email" type="email" inputMode="email" defaultValue={c?.email ?? ""} />
        </div>
        <div>
          <label htmlFor="phone">{f.phone}</label>
          <input id="phone" name="phone" type="tel" defaultValue={c?.phone ?? ""} />
        </div>
      </div>
      <div>
        <label htmlFor="service_address">{f.serviceAddress}</label>
        <textarea id="service_address" name="service_address" rows={2} defaultValue={c?.service_address ?? ""} placeholder={f.serviceAddressPlaceholder} />
      </div>
      <div>
        <label htmlFor="billing_address">{f.billingAddress}</label>
        <textarea id="billing_address" name="billing_address" rows={2} defaultValue={c?.billing_address ?? ""} />
      </div>
      <div>
        <label htmlFor="qbo_display_name">{f.qboName}</label>
        <input id="qbo_display_name" name="qbo_display_name" defaultValue={c?.qbo_display_name ?? ""} placeholder={f.qboNamePlaceholder} />
        <p className="mt-1 text-xs text-muted">{f.qboNameHint}</p>
      </div>
      <div>
        <label htmlFor="notes">{f.notes}</label>
        <textarea id="notes" name="notes" rows={2} defaultValue={c?.notes ?? ""} placeholder={f.notesPlaceholder} />
      </div>
      <FormMessage result={result} />
      <SubmitButton>{c ? f.saveChanges : f.saveCustomer}</SubmitButton>
    </form>
  );
}
