import Link from "next/link";
import { ChevronLeft } from "lucide-react";

/** A big, plainly labeled way back to the screen above ("‹ Invoices"). */
export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="flex h-11 shrink-0 items-center gap-0.5 rounded-xl bg-card pl-1 pr-3 font-semibold text-navy transition-colors hover:bg-line"
    >
      <ChevronLeft aria-hidden size={22} strokeWidth={2.5} />
      {label}
    </Link>
  );
}
