import Link from "next/link";
import { requireContractor } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { getT } from "@/i18n/server";

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ added?: string; skipped?: string }> }) {
  const { contractor } = await requireContractor();
  const q = await searchParams;
  const added = Math.max(0, Number(q.added) || 0);
  const skipped = Math.max(0, Number(q.skipped) || 0);
  const customers = await getStore().listCustomers(contractor.id);
  const t = await getT();
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-medium">{t.customers.title}</h1>
        <Link href="/customers/new" className="btn-primary">
          {t.customers.add}
        </Link>
      </div>
      {(added > 0 || skipped > 0) && (
        <p role="status" className="callout" data-testid="import-result">
          {added > 0 ? t.customers.added(added) : t.customers.noneAdded}
          {skipped > 0 && t.customers.skipped(skipped)}
        </p>
      )}
      <Link href="/customers/import" className="btn-secondary w-full">
        {t.customers.importLink}
      </Link>
      {customers.length === 0 ? (
        <p className="card text-sm text-muted">{t.customers.empty}</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-card">
          {customers.map((c) => (
            <li key={c.id}>
              <Link href={`/customers/${c.id}`} className="block px-4 py-3">
                <p className="font-medium">{c.display_name}</p>
                <p className="text-xs text-muted">{[c.company, c.email, c.phone].filter(Boolean).join(" · ") || t.customers.noContactInfo}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
