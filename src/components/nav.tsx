"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { House, FileText, Users, HardHat } from "lucide-react";
import { useT } from "@/i18n/client";

/**
 * The menu along the bottom: four labeled tabs. The current tab's icon sits in a tinted pill so
 * it's easy to see where you are. New invoice lives on Home and the Invoices screen instead.
 */
export function BottomNav() {
  const path = usePathname();
  const t = useT();
  const items = [
    { href: "/dashboard", label: t.common.nav.home, Icon: House },
    { href: "/projects", label: t.common.nav.projects, Icon: HardHat },
    { href: "/invoices", label: t.common.nav.invoices, Icon: FileText },
    { href: "/customers", label: t.common.nav.customers, Icon: Users },
  ];
  return (
    <nav
      aria-label={t.common.nav.label}
      className="fixed inset-x-0 bottom-0 z-10 border-t border-line-strong bg-card pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="mx-auto grid max-w-2xl grid-cols-4">
        {items.map(({ Icon, ...it }) => {
          const active = path === it.href || path.startsWith(`${it.href}/`);
          return (
            <li key={it.href}>
              <Link
                href={it.href}
                aria-current={active ? "page" : undefined}
                className={`flex h-[4.5rem] flex-col items-center justify-center gap-0.5 text-sm transition-colors ${
                  active ? "font-bold text-accent" : "font-semibold text-muted hover:text-navy"
                }`}
              >
                <span className={`flex rounded-2xl px-4 py-0.5 ${active ? "bg-accent-soft" : ""}`}>
                  <Icon aria-hidden size={24} strokeWidth={2} />
                </span>
                {it.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
