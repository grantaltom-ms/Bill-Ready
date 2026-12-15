import Link from "next/link";
import { requireContractor } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { ProjectForm } from "@/components/project-form";
import { getT } from "@/i18n/server";

export default async function NewProjectPage({ searchParams }: { searchParams: Promise<{ customer?: string }> }) {
  const { customer } = await searchParams;
  const { contractor } = await requireContractor();
  const t = await getT();
  const customers = await getStore().listCustomers(contractor.id);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">{t.projects.newPage.title}</h1>
      {customers.length === 0 ? (
        <div className="card space-y-3">
          <p className="text-sm text-muted">{t.projects.newPage.needCustomer}</p>
          <Link href="/customers/new?next=/projects/new" className="btn-primary w-full">
            {t.projects.newPage.addFirstCustomer}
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
