-- Bill Ready: projects and project expenses.
--
-- A project is one job for one customer ("Smith kitchen remodel"). Costs the contractor
-- pays for that job (materials, rentals, subs) are recorded as expenses on the project.
-- Each expense says how it should be billed: passed through at cost, marked up by a
-- percentage, taxable or not, or not billed at all. Expenses become invoice lines; an
-- expense can sit on only one live invoice at a time, so nothing is billed twice.
--
-- `source` / `source_ref` / `receipt_path` leave room for later feeds (bank and card
-- transactions, WhatsApp messages) to drop expenses into a project without schema changes.
--
-- Additive only: no existing column or row is changed.

-- ---------- projects

create table if not exists br_projects (
  id uuid primary key default gen_random_uuid(),
  contractor_id uuid not null references br_contractors(id) on delete cascade,
  customer_id uuid not null references br_customers(id) on delete restrict,
  name text not null check (length(trim(name)) between 1 and 120),
  site_address text,
  status text not null default 'active' check (status in ('active', 'done')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists br_projects_contractor_idx on br_projects (contractor_id, status, created_at desc);
create index if not exists br_projects_customer_idx on br_projects (customer_id);

alter table br_projects enable row level security;
drop policy if exists "members all projects" on br_projects;
create policy "members all projects" on br_projects
  for all using (br_is_member(contractor_id)) with check (br_is_member(contractor_id));

-- ---------- invoices can belong to a project

alter table br_invoices add column if not exists project_id uuid references br_projects(id) on delete set null;
create index if not exists br_invoices_project_idx on br_invoices (project_id);

-- ---------- expenses

create table if not exists br_expenses (
  id uuid primary key default gen_random_uuid(),
  contractor_id uuid not null references br_contractors(id) on delete cascade,
  project_id uuid not null references br_projects(id) on delete cascade,
  expense_date date not null default current_date,
  vendor text,
  description text not null check (length(trim(description)) between 1 and 500),
  amount numeric(12,2) not null check (amount >= 0),           -- what the contractor paid
  billable boolean not null default true,                      -- false = job cost only, never on an invoice
  markup_pct numeric(7,3) not null default 0 check (markup_pct >= 0 and markup_pct <= 1000), -- 0 = pass through at cost
  taxable boolean not null default false,
  source text not null default 'manual' check (source in ('manual', 'receipt_scan', 'bank_feed', 'card_feed', 'whatsapp')),
  source_ref text,                                             -- id from the feed, so the same transaction isn't added twice
  receipt_path text,                                           -- object path in the br-receipts storage bucket
  invoice_id uuid references br_invoices(id) on delete set null, -- the live invoice this cost is billed on
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists br_expenses_project_idx on br_expenses (project_id, expense_date desc);
create index if not exists br_expenses_invoice_idx on br_expenses (invoice_id);
create unique index if not exists br_expenses_source_ref_uniq
  on br_expenses (contractor_id, source, source_ref) where source_ref is not null;

alter table br_expenses enable row level security;
drop policy if exists "members all expenses" on br_expenses;
create policy "members all expenses" on br_expenses
  for all using (br_is_member(contractor_id)) with check (br_is_member(contractor_id));

-- ---------- invoice lines remember which expense they came from

alter table br_invoice_lines add column if not exists expense_id uuid references br_expenses(id) on delete set null;
create index if not exists br_invoice_lines_expense_idx on br_invoice_lines (expense_id);

-- ---------- keep "which invoice is this expense billed on" in step with invoice lines
--
-- The app rewrites an invoice's lines on every save (delete all, insert again), so these
-- row triggers unlink on delete and relink on insert. An expense already billed on another
-- invoice that isn't void cannot be added again.

create or replace function br_expense_line_linked()
returns trigger language plpgsql set search_path = public as $$
declare other_invoice uuid; other_status br_invoice_status; other_number integer;
begin
  if tg_op in ('DELETE', 'UPDATE') and old.expense_id is not null then
    update br_expenses set invoice_id = null, updated_at = now()
     where id = old.expense_id and invoice_id = old.invoice_id;
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.expense_id is not null then
    -- Lock the cost first, so two saves at the same moment can't both see it as free.
    select e.invoice_id into other_invoice from br_expenses e where e.id = new.expense_id for update;
    if other_invoice is not null and other_invoice <> new.invoice_id then
      select i.status, i.invoice_number into other_status, other_number from br_invoices i where i.id = other_invoice;
      if other_status is distinct from 'void' then
        raise exception 'expense already billed on invoice #%', other_number using errcode = 'P0001';
      end if;
    end if;
    update br_expenses set invoice_id = new.invoice_id, updated_at = now()
     where id = new.expense_id and contractor_id = new.contractor_id;
  end if;
  return null;
end $$;

drop trigger if exists br_expense_line_linked on br_invoice_lines;
create trigger br_expense_line_linked
  after insert or delete or update of expense_id, invoice_id on br_invoice_lines
  for each row execute function br_expense_line_linked();

-- Replace all of an invoice's lines in one step. If any line is refused (for example a cost
-- already billed elsewhere), nothing changes: the invoice keeps its old lines.
-- Runs as the signed-in user, so row-level security still decides what they can touch.
create or replace function br_replace_invoice_lines(p_invoice uuid, p_lines jsonb)
returns void language plpgsql security invoker set search_path = public as $$
declare v_contractor uuid;
begin
  select contractor_id into v_contractor from br_invoices where id = p_invoice for update;
  if v_contractor is null then
    raise exception 'invoice not found' using errcode = 'P0002';
  end if;
  delete from br_invoice_lines where invoice_id = p_invoice;
  insert into br_invoice_lines (invoice_id, contractor_id, "position", description, quantity, rate, amount, taxable, expense_id)
  select p_invoice, v_contractor, x."position", x.description, x.quantity, x.rate, x.amount, coalesce(x.taxable, false), x.expense_id
    from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb))
      as x("position" integer, description text, quantity numeric, rate numeric, amount numeric, taxable boolean, expense_id uuid)
   order by x."position";
end $$;
revoke all on function br_replace_invoice_lines(uuid, jsonb) from public, anon;
grant execute on function br_replace_invoice_lines(uuid, jsonb) to authenticated;

-- Voiding an invoice frees its expenses so they can be billed again.
create or replace function br_invoice_voided_release_expenses()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.status = 'void' and old.status is distinct from 'void' then
    update br_expenses set invoice_id = null, updated_at = now() where invoice_id = new.id;
  end if;
  return null;
end $$;

drop trigger if exists br_invoice_voided_release_expenses on br_invoices;
create trigger br_invoice_voided_release_expenses
  after update of status on br_invoices
  for each row execute function br_invoice_voided_release_expenses();

-- ---------- receipt photos (private bucket, folder per contractor)

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('br-receipts', 'br-receipts', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'])
on conflict (id) do nothing;

drop policy if exists "br members read receipts" on storage.objects;
create policy "br members read receipts" on storage.objects for select to authenticated
  using (bucket_id = 'br-receipts' and br_is_member(((storage.foldername(name))[1])::uuid));

drop policy if exists "br members add receipts" on storage.objects;
create policy "br members add receipts" on storage.objects for insert to authenticated
  with check (bucket_id = 'br-receipts' and br_is_member(((storage.foldername(name))[1])::uuid));

drop policy if exists "br members replace receipts" on storage.objects;
create policy "br members replace receipts" on storage.objects for update to authenticated
  using (bucket_id = 'br-receipts' and br_is_member(((storage.foldername(name))[1])::uuid));

drop policy if exists "br members remove receipts" on storage.objects;
create policy "br members remove receipts" on storage.objects for delete to authenticated
  using (bucket_id = 'br-receipts' and br_is_member(((storage.foldername(name))[1])::uuid));
