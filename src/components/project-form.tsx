"use client";

import { useActionState } from "react";
import { saveProjectAction, type ActionResult } from "@/app/actions";
import { FormMessage, SubmitButton } from "@/components/forms";
import type { Customer, Project } from "@/lib/types";

export function ProjectForm({ customers, project, customerId }: { customers: Customer[]; project?: Project; customerId?: string }) {
  const [result, action] = useActionState<ActionResult | null, FormData>(saveProjectAction, null);
  const p = project;
  return (
    <form action={action} className="space-y-4">
      {p && <input type="hidden" name="id" value={p.id} />}
      <div>
        <label htmlFor="customer_id">Customer</label>
        <select id="customer_id" name="customer_id" required defaultValue={p?.customer_id ?? customerId ?? ""}>
          <option value="">Choose a customer…</option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.display_name}
              {c.company ? ` — ${c.company}` : ""}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="name">Project name</label>
        <input id="name" name="name" required maxLength={120} defaultValue={p?.name} placeholder="Unit 4 bathroom remodel" autoFocus={!p} />
      </div>
      <div>
        <label htmlFor="site_address">Job site (optional)</label>
        <textarea id="site_address" name="site_address" rows={2} defaultValue={p?.site_address ?? ""} placeholder="Where the work happens" />
      </div>
      <div>
        <label htmlFor="notes">Notes (only you see these)</label>
        <textarea id="notes" name="notes" rows={2} defaultValue={p?.notes ?? ""} placeholder="Scope, lockbox code, who to call" />
      </div>
      {p && (
        <div>
          <label htmlFor="status">Status</label>
          <select id="status" name="status" defaultValue={p.status}>
            <option value="active">Active</option>
            <option value="done">Done</option>
          </select>
        </div>
      )}
      <FormMessage result={result} />
      <SubmitButton>{p ? "Save project" : "Create project"}</SubmitButton>
    </form>
  );
}
