import Link from "next/link";
import { requireContractor } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { ProjectForm } from "@/components/project-form";

export default async function NewProjectPage({ searchParams }: { searchParams: Promise<{ customer?: string }> }) {
  const { customer } = await searchParams;
  const { contractor } = await requireContractor();
  const customers = await getStore().listCustomers(contractor.id);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">New project</h1>
      {customers.length === 0 ? (
        <div className="card space-y-3">
          <p className="text-sm text-muted">Every project belongs to a customer. Add one first.</p>
          <Link href="/customers/new?next=/projects/new" className="btn-primary w-full">
            Add your first customer
          </Link>
        </div>
      ) : (
        <div className="card">
          <ProjectForm customers={customers} customerId={customer} />
        </div>
      )}
    </div>
  );
}
