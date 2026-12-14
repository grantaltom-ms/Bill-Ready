-- Bill Ready: the language a contractor picked for the app (Spanish or English).
--
-- Chosen at first-time setup and changeable in Settings. Contractor screens show in this
-- language; customer-facing pages (invoice email, pay page, PDF) stay English for now.
--
-- Additive only: existing businesses get 'en', which is what they see today.

alter table br_contractors add column if not exists locale text not null default 'en'
  check (locale in ('en', 'es'));
