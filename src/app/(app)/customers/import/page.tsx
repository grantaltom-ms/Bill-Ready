import Link from "next/link";
import { requireContractor } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { CustomerImport } from "@/components/customer-import";

export default async function ImportCustomersPage() {
  const { contractor } = await requireContractor();
  const customers = await getStore().listCustomers(contractor.id);
  // Only what's needed to spot repeats.
  const known = customers.map((c) => ({ display_name: c.display_name, company: c.company, email: c.email, phone: c.phone }));
  return (
    <div className="space-y-4">
      <div>
        <Link href="/customers" className="text-sm text-accent">
          ← Customers
        </Link>
        <h1 className="mt-1 text-xl font-medium">Import from old invoices</h1>
        <p className="mt-1 text-sm text-muted">
          Upload invoices you&apos;ve sent before. Bill Ready finds who they were billed to, and you pick who to add. People already in your
          customers are skipped. The files aren&apos;t kept.
        </p>
      </div>
      <CustomerImport known={known} />
    </div>
  );
}
