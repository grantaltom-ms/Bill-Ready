-- Bill Ready: automatic payment reminders and where each invoice stands.
--
-- 1. Reminders. A contractor turns them on in Settings and picks when they go out, counted in
--    days from the due date (-3 = three days before, 0 = on the due date, 7 = a week late).
--    Off by default, so no customer gets an email nobody asked for. Each invoice can also be
--    left out (reminders_paused). A daily job sends at most one reminder per invoice per run.
--
-- 2. Invoice activity. One row per thing that happened to an invoice: sent, opened by the
--    customer, reminder sent, payment started, money arrived, payment bounced. The invoice page
--    shows them as a timeline, and the contractor can be emailed at each step (alert_emails).
--    A reminder row carries its step (days from due) and is unique per invoice and step, so the
--    same reminder can never go out twice, even if the daily job runs twice.
--
-- Additive only: no existing column or row is changed. Existing businesses get reminders off and
-- alert emails on; existing invoices have no activity rows and no "opened" date.

alter table br_contractors add column if not exists reminders_enabled boolean not null default false;
alter table br_contractors add column if not exists reminder_days integer[] not null default '{0,3,7,14}'
  check (cardinality(reminder_days) <= 10 and -30 <= all (reminder_days) and 90 >= all (reminder_days));
alter table br_contractors add column if not exists alert_emails boolean not null default true;

alter table br_invoices add column if not exists reminders_paused boolean not null default false;
alter table br_invoices add column if not exists first_viewed_at timestamptz;
alter table br_invoices add column if not exists last_viewed_at timestamptz;

create table if not exists br_invoice_events (
  id uuid primary key default gen_random_uuid(),
  contractor_id uuid not null references br_contractors(id) on delete cascade,
  invoice_id uuid not null references br_invoices(id) on delete cascade,
  kind text not null check (kind in ('sent', 'viewed', 'reminder', 'payment_started', 'payment_received', 'payment_failed')),
  -- Reminders only: days from the due date this reminder was for.
  step integer,
  amount numeric(12,2),
  detail text check (detail is null or length(detail) <= 300),
  created_at timestamptz not null default now()
);
create index if not exists br_invoice_events_invoice_idx on br_invoice_events (invoice_id, created_at desc);
create unique index if not exists br_invoice_events_one_reminder_per_step
  on br_invoice_events (invoice_id, step) where kind = 'reminder';

alter table br_invoice_events enable row level security;
drop policy if exists "members read invoice events" on br_invoice_events;
create policy "members read invoice events" on br_invoice_events
  for select using (br_is_member(contractor_id));
drop policy if exists "members add invoice events" on br_invoice_events;
create policy "members add invoice events" on br_invoice_events
  for insert with check (br_is_member(contractor_id));
-- Updates and deletes go through the server (service role) only.
