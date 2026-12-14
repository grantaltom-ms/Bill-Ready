-- Bill Ready: where the work was done, asked before an invoice is finalized.
--
-- Washington sales tax on construction work follows the place the work was done. Before a
-- draft invoice can be sent, the contractor answers what city the job was in; the app looks
-- up that place's rate in Washington DOR's quarterly rate table and puts it on the invoice.
--
--   work_city          the place as answered ("Renton", "Unincorporated King County")
--   tax_location_code  DOR's 4-digit location code for it, when the rate came from DOR
--   tax_rate_source    'wa_dor' = looked up for work_city; 'manual' = typed or changed by the contractor
--
-- Additive only: no existing column or row is changed. Existing invoices keep null here.

alter table br_invoices add column if not exists work_city text check (work_city is null or length(trim(work_city)) between 1 and 80);
alter table br_invoices add column if not exists tax_location_code text check (tax_location_code is null or tax_location_code ~ '^[0-9]{4}$');
alter table br_invoices add column if not exists tax_rate_source text check (tax_rate_source is null or tax_rate_source in ('wa_dor', 'manual'));
