import Link from "next/link";
import { requireContractor } from "@/lib/auth";
import { getStore } from "@/lib/db";

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ added?: string; skipped?: string }> }) {
  const { contractor } = await requireContractor();
  const q = await searchParams;
  const added = Math.max(0, Number(q.added) || 0);
  const skipped = Math.max(0, Number(q.skipped) || 0);
  const customers = await getStore().listCustomers(contractor.id);
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-medium">Customers</h1>
        <Link href="/customers/new" className="btn-primary">
          Add customer
        </Link>
      </div>
      {(added > 0 || skipped > 0) && (
        <p role="status" className="callout" data-testid="import-result">
          {added > 0 ? `Added ${added} ${added === 1 ? "customer" : "customers"} from your invoices.` : "No new customers added."}
          {skipped > 0 && ` Skipped ${skipped} already in your list.`}
        </p>
      )}
      <Link href="/customers/import" className="btn-secondary w-full">
        Import from old invoices
      </Link>
      {customers.length === 0 ? (
        <p className="card text-sm text-muted">No customers yet. Add the people you bill (landlords, property managers, homeowners), or import them from invoices you&apos;ve sent before.</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-card">
          {customers.map((c) => (
            <li key={c.id}>
              <Link href={`/customers/${c.id}`} className="block px-4 py-3">
                <p className="font-medium">{c.display_name}</p>
                <p className="text-xs text-muted">{[c.company, c.email, c.phone].filter(Boolean).join(" · ") || "No contact info"}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
