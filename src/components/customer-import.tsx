"use client";

import { useActionState, useState } from "react";
import { importCustomersAction } from "@/app/setup-actions";
import type { ActionResult } from "@/app/actions";
import { FormMessage, SubmitButton } from "@/components/forms";
import { FoundCustomers, keptCustomersJson } from "@/components/found-customers";
import { PastInvoiceUpload } from "@/components/past-invoice-upload";
import { mergeCustomers, type CustomerRow, type KnownCustomer } from "@/lib/invoice-import/merge";
import type { PastInvoiceReading } from "@/lib/invoice-import/reader";

/** Customers page → upload past invoices → tick who to add. Already-saved customers are skipped. */
export function CustomerImport({ known }: { known: KnownCustomer[] }) {
  const [result, action] = useActionState<ActionResult | null, FormData>(importCustomersAction, null);
  const [count, setCount] = useState(0);
  const [sample, setSample] = useState(false);
  const [rows, setRows] = useState<CustomerRow[]>([]);

  function onRead(readings: PastInvoiceReading[]) {
    setCount((n) => n + readings.length);
    if (readings.some((r) => r.sample)) setSample(true);
    setRows((rs) => mergeCustomers(rs, readings, known));
  }

  const kept = rows.filter((r) => r.keep && !r.existing_name).length;
  const nothingFound = count > 0 && rows.length === 0;

  return (
    <div className="space-y-4" data-testid="customer-import">
      <PastInvoiceUpload onRead={onRead} readCount={count} />
      {sample && <p className="callout callout-warn text-sm">Demo: this shows sample invoices, not the ones you picked.</p>}
      {nothingFound && <p className="card text-sm text-muted">No customers were found on those invoices.</p>}
      <FoundCustomers rows={rows} onChange={setRows} />
      {rows.length > 0 && (
        <form action={action} className="space-y-3">
          <input type="hidden" name="customers" value={keptCustomersJson(rows)} />
          <FormMessage result={result} />
          {kept > 0 && (
            <SubmitButton pendingText="Adding…">
              Add {kept} {kept === 1 ? "customer" : "customers"}
            </SubmitButton>
          )}
        </form>
      )}
    </div>
  );
}
