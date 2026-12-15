import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContractor } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { fmtDate, fmtMoney } from "@/lib/money";
import { appUrl } from "@/lib/stripe";
import { StatusPill } from "@/components/status";
import { InvoiceActions } from "@/components/invoice-actions";
import { JobCity } from "@/components/job-city";
import { waRatesQuick } from "@/lib/tax/job-city";
import { getLocale, getT } from "@/i18n/server";
import { InvoiceProgress } from "@/components/invoice-progress";
import { InvoiceReminders } from "@/components/invoice-reminders";
import { nextReminderDate, todaySeattle } from "@/lib/reminders";
import { BackLink } from "@/components/back-link";

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { contractor } = await requireContractor();
  const store = getStore();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const m = t.invoices.detail;
  const invoice = await store.getInvoice(contractor.id, id);
  if (!invoice) notFound();
  const [project, events] = await Promise.all([
    invoice.project_id ? store.getProject(contractor.id, invoice.project_id) : null,
    store.listInvoiceEvents(contractor.id, invoice.id),
  ]);
  const due = invoice.total - invoice.amount_paid;
  const payUrl = `${appUrl()}/pay/${invoice.public_token}`;
  const isDraft = invoice.status === "draft";
  // City suggestions for the "where was the work done?" question; never hold the page up for them.
  const r = t.activity.reminders;
  const sentSteps = events.filter((e) => e.kind === "reminder" && e.step !== null).map((e) => e.step!);
  const closed = invoice.status === "paid" || invoice.status === "void";
  const next = nextReminderDate(invoice, contractor, sentSteps, todaySeattle());
  const reminderNote = !contractor.reminders_enabled
    ? r.offForBusiness
    : invoice.reminders_paused
      ? r.paused
      : closed || due <= 0
        ? r.done
        : isDraft
          ? r.notOut
          : !invoice.customer.email
            ? r.noEmail
            : invoice.bank_payment_status === "processing"
              ? r.pending
              : next
                ? r.next(fmtDate(next, locale))
                : r.noneLeft;
  const cities = isDraft ? ((await waRatesQuick(invoice.issue_date))?.locations.map((l) => l.label) ?? []) : [];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <BackLink href="/invoices" label={t.invoices.list.title} />
        <h1 className="truncate">{m.heading(invoice.invoice_number)}</h1>
      </div>

      <section className="card">
        <Link href={`/customers/${invoice.customer.id}`} className="font-display block text-xl text-navy">
          {invoice.customer.display_name}
        </Link>
        {project && (
          <Link href={`/projects/${project.id}`} className="block text-[15px] text-muted" data-testid="invoice-project">
            {project.name}
          </Link>
        )}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <span>
            <span className="block text-sm text-muted">{invoice.status === "paid" ? m.paid : m.balanceDue}</span>
            <span className="money block text-[2rem] leading-tight" data-testid="balance-due">
              {fmtMoney(invoice.status === "paid" ? invoice.amount_paid : due)}
            </span>
          </span>
          <StatusPill
            status={invoice.status}
            dueDate={invoice.due_date}
            bank={invoice.bank_payment_status}
            viewed={invoice.first_viewed_at}
          />
        </div>
        <p className="mt-1 text-sm text-muted">
          {m.issuedDue(fmtDate(invoice.issue_date, locale), fmtDate(invoice.due_date, locale))}
          {invoice.paid_at ? m.paidOn(fmtDate(invoice.paid_at.slice(0, 10), locale)) : ""}
        </p>
      </section>

      {invoice.status !== "paid" && invoice.status !== "void" && invoice.bank_payment_status === "processing" && (
        <p className="callout" data-testid="bank-transfer-note">
          {m.bankProcessing(
            invoice.customer.display_name,
            fmtMoney(invoice.bank_payment_amount ?? due),
            invoice.bank_payment_updated_at ? fmtDate(invoice.bank_payment_updated_at.slice(0, 10), locale) : null,
          )}
        </p>
      )}
      {invoice.status !== "paid" && invoice.status !== "void" && invoice.bank_payment_status === "failed" && (
        <p className="callout callout-error" data-testid="bank-transfer-note">
          {m.bankFailed(
            invoice.customer.display_name,
            fmtMoney(invoice.bank_payment_amount ?? due),
            invoice.bank_payment_updated_at ? fmtDate(invoice.bank_payment_updated_at.slice(0, 10), locale) : null,
          )}
        </p>
      )}

      {isDraft && <JobCity invoice={invoice} cities={cities} />}

      <InvoiceActions invoice={invoice} payUrl={payUrl} />

      {!isDraft && invoice.status !== "void" && <InvoiceProgress invoice={invoice} events={events} t={t} locale={locale} />}

      {!closed && (
        <InvoiceReminders
          invoiceId={invoice.id}
          note={reminderNote}
          businessOn={contractor.reminders_enabled}
          paused={invoice.reminders_paused}
          canToggle={!closed}
        />
      )}

      <section className="card">
        <ul className="divide-y divide-line">
          {invoice.lines.map((l) => (
            <li key={l.id} className="flex justify-between gap-3 py-2.5 text-[15px]">
              <span>
                {l.description}
                <span className="block text-sm text-muted">
                  {l.quantity} × {fmtMoney(l.rate)}
                  {l.taxable ? m.lineTaxable : ""}
                </span>
              </span>
              <span className="tabular-nums">{fmtMoney(l.amount)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-2 space-y-1 border-t border-line pt-3 text-[15px]">
          <Row label={m.subtotal} value={fmtMoney(invoice.subtotal)} />
          <Row label={m.tax((invoice.tax_rate * 100).toFixed(2), invoice.work_city)} value={fmtMoney(invoice.tax_amount)} />
          <Row label={m.total} value={fmtMoney(invoice.total)} bold />
          {invoice.amount_paid > 0 && <Row label={m.paid} value={`−${fmtMoney(invoice.amount_paid)}`} />}
        </div>
        {invoice.notes && <p className="mt-3 text-[15px] text-muted">{invoice.notes}</p>}
      </section>

      {invoice.payments.length > 0 && (
        <section className="card" data-testid="payments">
          <h2 className="mb-2 font-medium">{m.payments}</h2>
          <ul className="divide-y divide-line text-[15px]">
            {invoice.payments.map((p) => (
              <li key={p.id} className="flex justify-between py-2">
                <span>
                  {fmtDate(p.received_at.slice(0, 10), locale)} · {m.method[p.method] ?? p.method}
                  {p.note ? <span className="block text-sm text-muted">{p.note}</span> : null}
                </span>
                <span className="tabular-nums">{fmtMoney(p.amount)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex gap-2">
        <a href={`/api/invoices/${invoice.id}/pdf`} className="btn-secondary flex-1" target="_blank" rel="noreferrer">
          {m.pdf}
        </a>
        {invoice.status !== "paid" && invoice.status !== "void" && (
          <Link href={`/invoices/${invoice.id}/edit`} className="btn-secondary flex-1">
            {t.common.edit}
          </Link>
        )}
      </div>
    </div>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between ${bold ? "money text-[17px]" : ""}`}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
