export const dynamic = "force-dynamic";
import { requireContractor } from "@/lib/auth";
import Link from "next/link";
import { Settings } from "lucide-react";
import { BottomNav } from "@/components/nav";
import { isDemoMode } from "@/lib/mode";
import { getT } from "@/i18n/server";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { contractor } = await requireContractor();
  const t = await getT();
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="sticky top-0 z-10 border-b border-line bg-card">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2 py-1 pl-4 pr-1.5">
          <Link href="/dashboard" className="font-display truncate text-[17px] text-navy">
            {contractor.business_name}
          </Link>
          <Link
            href="/settings"
            aria-label={t.common.nav.settings}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted transition-colors hover:bg-background hover:text-navy"
          >
            <Settings aria-hidden size={24} strokeWidth={2} />
          </Link>
        </div>
      </header>
      {isDemoMode && (
        <p data-testid="demo-banner" className="bg-amber/15 px-4 py-2 text-center text-sm text-navy">
          {t.common.demoBanner}
        </p>
      )}
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 pb-32 pt-4">{children}</main>
      <BottomNav />
    </div>
  );
}
