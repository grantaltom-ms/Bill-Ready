import { CustomerForm } from "@/components/customer-form";
import { getT } from "@/i18n/server";

export default async function NewCustomerPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const t = await getT();
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">{t.customers.newTitle}</h1>
      <CustomerForm next={next} />
    </div>
  );
}
