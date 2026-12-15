import Link from "next/link";
import { requireContractor } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { fmtMoney, todayISO } from "@/lib/money";
import { getT } from "@/i18n/server";
import { ChevronRight, HardHat, Plus, ReceiptText, Users } from "lucide-react";

export default async function Dashboard() {
  const { contractor } = await requireContractor();
  const t = await getT();
  const store = getStore();
  const [invoices, projects] = await Promise.all([store.listInvoices(contractor.id), store.listProjects(contractor.id)]);
  const toBill = projects.filter((p) => p.unbilled_count > 0);
  const toBillCost = toBill.reduce((a, p) => a + p.unbilled_charge, 0);
  const today = todayISO();
  const open = invoices.filter((i) => i.status === "sent");
  const outstanding = open.reduce((a, i) => a + (i.total - i.amount_paid), 0);
  const overdue = open.filter((i) => i.due_date < today).reduce((a, i) => a + (i.total - i.amount_paid), 0);
  const month = today.slice(0, 7);
  const paidThisMonth = invoices
    .filter((i) => i.status === "paid" && (i.paid_at ?? "").startsWith(month))
    .reduce((a, i) => a + i.amount_paid, 0);
  const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
  // What needs the contractor, most urgent first: bank transfers that bounced, then late invoices.
  const failed = invoices.filter((i) => i.status === "sent" && i.bank_payment_status === "failed");
  const late = open
    .filter((i) => i.due_date < today && i.bank_payment_status !== "failed")
    .sort((a, b) => a.due_date.localeCompare(b.due_date));
  const nothing = failed.length === 0 && late.length === 0 && toBill.length === 0;

  return (
    <div className="space-y-4">
      {!contractor.stripe_onboarded && (
        <Link href="/settings" className="card block border-2 border-accent/30">
          <p className="font-display text-accent">{t.dashboard.connectTitle}</p>
          <p className="text-[15px] text-muted">{t.dashboard.connectBody}</p>
        </Link>
      )}

      <section className="card px-5" data-testid="owed-card">
        <p className="text-[15px] text-muted">{t.dashboard.owedToYou}</p>
        <p className="money text-[2rem] leading-tight" data-testid="outstanding">
          {fmtMoney(outstanding)}
        </p>
        {overdue > 0 && (
          <p className="text-[15px] font-semibold text-warn" data-testid="overdue">
            {t.dashboard.lateShare(fmtMoney(overdue))}
          </p>
        )}
        <p className="text-[15px] text-muted" data-testid="paid-this-month">
          {t.dashboard.paidThisMonthLine(fmtMoney(paidThisMonth))}
        </p>
      </section>

      <div className="grid grid-cols-2 gap-3">
        <Tile href="/invoices/new" label={t.dashboard.newInvoice} Icon={Plus} primary />
        <Tile href="/projects" label={t.dashboard.addCost} Icon={ReceiptText} />
        <Tile href="/customers" label={t.common.nav.customers} Icon={Users} />
        <Tile href="/projects" label={t.common.nav.projects} Icon={HardHat} />
      </div>

      <section>
        <h2 className="mb-2 text-lg">{t.dashboard.needsAttention}</h2>
        {invoices.length === 0 && toBill.length === 0 ? (
          <p className="card text-[15px] text-muted">{t.dashboard.noInvoices}</p>
        ) : nothing ? (
          <p className="card text-[15px] text-muted" data-testid="nothing-needed">
            {t.dashboard.nothingNeeded}
          </p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-2xl bg-card" data-testid="attention-list">
            {failed.map((i) => (
              <Row
                key={i.id}
                href={`/invoices/${i.id}`}
                title={t.dashboard.transferFailed(i.customer.display_name)}
                sub={t.dashboard.invoiceLine(i.invoice_number, fmtMoney(i.total - i.amount_paid))}
                warn
              />
            ))}
            {late.map((i) => (
              <Row
                key={i.id}
                href={`/invoices/${i.id}`}
                title={t.dashboard.daysLate(i.customer.display_name, daysBetween(i.due_date, today))}
                sub={t.dashboard.invoiceLine(i.invoice_number, fmtMoney(i.total - i.amount_paid))}
                warn
              />
            ))}
            {toBill.length > 0 && (
              <Row
                href={toBill.length === 1 ? `/projects/${toBill[0].id}` : "/projects"}
                title={t.dashboard.readyToBill(fmtMoney(toBillCost))}
                sub={`${toBill.length === 1 ? toBill[0].name : t.dashboard.projectCount(toBill.length)} · ${t.dashboard.tapToBill}`}
                testId="unbilled-card"
              />
            )}
          </ul>
        )}
      </section>

    </div>
  );
}

function Tile({ href, label, Icon, primary }: { href: string; label: string; Icon: typeof Plus; primary?: boolean }) {
  return (
    <Link
      href={href}
      className={`font-display flex h-28 flex-col items-start justify-between rounded-2xl p-3.5 text-lg transition-colors ${
        primary ? "bg-accent text-accent-ink hover:bg-[var(--accent-press)]" : "bg-card text-navy hover:bg-white/70"
      }`}
    >
      <Icon aria-hidden size={30} strokeWidth={2.2} className={primary ? "" : "text-accent"} />
      <span className={primary ? "text-accent-ink" : ""}>{label}</span>
    </Link>
  );
}

function Row({ href, title, sub, warn, testId }: { href: string; title: string; sub: string; warn?: boolean; testId?: string }) {
  return (
    <li>
      <Link href={href} className="flex items-center justify-between gap-2 px-4 py-3" data-testid={testId}>
        <span className="min-w-0">
          <span className={`block font-semibold ${warn ? "text-warn" : ""}`}>{title}</span>
          <span className="block text-[15px] text-muted">{sub}</span>
        </span>
        <ChevronRight aria-hidden size={22} className="shrink-0 text-muted" />
      </Link>
    </li>
  );
}
