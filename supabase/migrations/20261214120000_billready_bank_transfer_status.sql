-- Bill Ready: customers pay invoices online by bank transfer (ACH) only.
--
-- A bank transfer takes a few business days to clear and can fail, so the invoice keeps track
-- of a transfer that is in flight. A cleared transfer becomes a normal br_payments row
-- (method 'ach'), which the existing trigger turns into "paid".
--
--   bank_payment_status      'processing' = started, not cleared; 'failed' = the bank turned it down
--   bank_payment_amount      amount of that transfer
--   bank_payment_updated_at  when the status last changed
--   bank_payment_note        short reason shown when a transfer failed
--
-- Additive only: no existing column or row is changed. Existing invoices keep null here.

alter table br_invoices add column if not exists bank_payment_status text
  check (bank_payment_status is null or bank_payment_status in ('processing', 'failed'));
alter table br_invoices add column if not exists bank_payment_amount numeric(12,2)
  check (bank_payment_amount is null or bank_payment_amount > 0);
alter table br_invoices add column if not exists bank_payment_updated_at timestamptz;
alter table br_invoices add column if not exists bank_payment_note text
  check (bank_payment_note is null or length(bank_payment_note) <= 300);
