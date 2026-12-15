import Link from "next/link";
import { requireContractor } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { CustomerImport } from "@/components/customer-import";
import { getT } from "@/i18n/server";

export default async function ImportCustomersPage() {
  const { contractor } = await requireContractor();
  const customers = await getStore().listCustomers(contractor.id);
  // Only what's needed to spot repeats.
  const t = await getT();
  const known = customers.map((c) => ({ display_name: c.display_name, company: c.company, email: c.email, phone: c.phone }));
  return (
    <div className="space-y-4">
      <div>
        <Link href="/customers" className="text-sm text-accent">
          {t.customers.import.back}
        </Link>
        <h1 className="mt-1 text-xl font-medium">{t.customers.import.title}</h1>
        <p className="mt-1 text-sm text-muted">{t.customers.import.intro}</p>
      </div>
      <CustomerImport known={known} />
    </div>
  );
}
