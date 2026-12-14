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
      <header className="sticky top-0 z-10 bg-navy text-cream">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <span className="truncate font-[family-name:var(--font-playfair)] text-lg">{contractor.business_name}</span>
          <span className="flex items-center gap-3">
            <span className="text-xs font-medium uppercase tracking-[0.18em] text-cream/70">{t.common.appName}</span>
            <Link href="/settings" aria-label={t.common.nav.settings} className="rounded p-1 text-cream/80 transition-colors hover:text-amber">
              <Settings aria-hidden size={20} strokeWidth={1.75} />
            </Link>
          </span>
        </div>
      </header>
      {isDemoMode && (
        <p data-testid="demo-banner" className="bg-amber/20 px-4 py-2 text-center text-sm text-navy">
          {t.common.demoBanner}
        </p>
      )}
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 pb-28 pt-4">{children}</main>
      <BottomNav />
    </div>
  );
}
