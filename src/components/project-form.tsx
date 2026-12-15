"use client";

import { useActionState } from "react";
import { saveProjectAction, type ActionResult } from "@/app/actions";
import { FormMessage, SubmitButton } from "@/components/forms";
import type { Customer, Project } from "@/lib/types";
import { useT } from "@/i18n/client";

export function ProjectForm({ customers, project, customerId }: { customers: Customer[]; project?: Project; customerId?: string }) {
  const [result, action] = useActionState<ActionResult | null, FormData>(saveProjectAction, null);
  const p = project;
  const t = useT();
  const m = t.projects.form;
  return (
    <form action={action} className="space-y-4">
      {p && <input type="hidden" name="id" value={p.id} />}
      <div>
        <label htmlFor="customer_id">{m.customer}</label>
        <select id="customer_id" name="customer_id" required defaultValue={p?.customer_id ?? customerId ?? ""}>
          <option value="">{m.chooseCustomer}</option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.display_name}
              {c.company ? ` — ${c.company}` : ""}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="name">{m.name}</label>
        <input id="name" name="name" required maxLength={120} defaultValue={p?.name} placeholder={m.namePlaceholder} autoFocus={!p} />
      </div>
      <div>
        <label htmlFor="site_address">{m.site}</label>
        <textarea id="site_address" name="site_address" rows={2} defaultValue={p?.site_address ?? ""} placeholder={m.sitePlaceholder} />
      </div>
      <div>
        <label htmlFor="notes">{m.notes}</label>
        <textarea id="notes" name="notes" rows={2} defaultValue={p?.notes ?? ""} placeholder={m.notesPlaceholder} />
      </div>
      {p && (
        <div>
          <label htmlFor="status">{m.status}</label>
          <select id="status" name="status" defaultValue={p.status}>
            <option value="active">{m.active}</option>
            <option value="done">{m.done}</option>
          </select>
        </div>
      )}
      <FormMessage result={result} />
      <SubmitButton>{p ? m.save : m.create}</SubmitButton>
    </form>
  );
}
