# Bill Ready

Phone-first invoicing for property-maintenance contractors: build the invoice from the truck, email a pay link, get paid by bank transfer (ACH) through Stripe, and hand the bookkeeper QuickBooks-ready CSVs.

**Stack:** Next.js 16 (App Router) · Supabase (auth + Postgres) · Stripe Connect · Resend · Vercel

## What's in v1

- Magic-link sign in; one business per account (team roles are modeled, not exposed yet)
- Customers with a separate "QuickBooks display name" so exports match QBO exactly
- Invoice builder with line items, per-line taxable flag, live totals, notes
- Invoice PDF, email send with pay link, public pay page (no login, long random token)
- Stripe Connect (Express) onboarding; Checkout per invoice; platform fee in basis points (`br_contractors.platform_fee_bps`, default 100 = 1%)
- Online payment is US bank transfer (ACH) only, no cards. A transfer shows as pending until Stripe says it cleared (then paid) or failed (customer can retry)
- Webhook marks invoices paid; idempotent on event id *and* payment intent
- Manual payments (check / cash / ACH), partial payments, void
- Voice invoicing: tap "Speak the invoice", describe the job, and get a draft to review before saving (Whisper for speech, Claude for line items)
- QBO CSV exports: customers, invoices (one row per line), payments
- Projects and job costs: one project per job, tied to a customer. Log what you paid (date, vendor, amount, optional receipt photo) and choose per cost: bill at cost, bill with a markup %, or don't bill; plus taxable or not. Tick costs and "Bill selected costs" turns them into editable invoice lines (markup folded into the line price). A cost sits on one live invoice at a time: removing its line or voiding the invoice frees it to bill again.
- Invoice status: each invoice shows where it stands (sent → opened → payment started → money arrived, or bounced) with an activity list. "Opened" counts when the customer opens the pay link (not the contractor's own look, not mail link scanners). The contractor gets an alert email, in their language, when a customer opens an invoice, starts a payment, pays, or a payment bounces (Settings, on by default)
- Automatic payment reminders (off until the contractor turns them on in Settings): polite emails to the customer on a schedule they pick (3 days before, on the due date, 3/7/14/30 days late). A daily job (`/api/cron/reminders`, Vercel Cron at 17:00 UTC) sends at most one per invoice per day, only the latest step that has come due, never the same step twice, and stops once the invoice is paid, voided, a bank transfer is on its way, or the contractor leaves that invoice out. Text-message reminders are not built yet (they need a texting service)

## Local setup

```bash
npm install
cp .env.example .env.local   # fill in the values below
npm run dev                  # http://localhost:3000
```

### Environment variables

| Variable | Where it comes from |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API (project `wpofxgejdlulxjvttgkz`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | same page, publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | same page, service role (server only — never expose) |
| `STRIPE_SECRET_KEY` | Stripe → Developers → API keys (use `sk_test_…` until launch) |
| `STRIPE_WEBHOOK_SECRET` | signing secret of the Stripe webhook destination for **Your account** events (payments) |
| `STRIPE_CONNECT_WEBHOOK_SECRET` | signing secret of the destination for **Connected accounts** events (contractor onboarding) |
| `OPENAI_API_KEY` | platform.openai.com → API keys (voice: speech to text) |
| `ANTHROPIC_API_KEY` | console.anthropic.com → API keys (voice: draft line items) |
| `RESEND_API_KEY`, `EMAIL_FROM` | resend.com; `EMAIL_FROM` must be on a verified domain |
| `CRON_SECRET` | any long random string; Vercel Cron sends it to the daily reminder job, which refuses calls without it |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` locally, `https://your-domain` in prod |

### Supabase

The schema is already applied to the project (migration `billready_initial_schema`): tables `br_contractors`, `br_contractor_members`, `br_customers`, `br_services`, `br_invoices`, `br_invoice_lines`, `br_payments`, `br_stripe_events`, with row-level security so a contractor only ever sees their own rows. Totals are recomputed by database triggers whenever lines or payments change, so the numbers can't drift from the data.

Projects and job costs add `supabase/migrations/20261201000000_billready_projects_expenses.sql`: tables `br_projects` and `br_expenses`, `br_invoices.project_id`, `br_invoice_lines.expense_id`, triggers that keep "which invoice is this cost on" in step with invoice lines (and refuse to bill a cost twice), and a private `br-receipts` storage bucket with one folder per contractor. It only adds; nothing existing changes. Apply it before deploying code that uses it. `br_expenses.source` / `source_ref` are there for later bank, card and WhatsApp feeds.

Bank transfers add `supabase/migrations/20261214120000_billready_bank_transfer_status.sql`: `br_invoices.bank_payment_status` (`processing` / `failed`), `bank_payment_amount`, `bank_payment_updated_at`, `bank_payment_note`. A cleared transfer is a normal `br_payments` row with method `ach`. Additive only.

Also enable **Authentication → Providers → Email** (magic link) and add `https://your-domain/auth/callback` (and the localhost one) to the redirect allow-list.

**Sign-in by texted code.** The sign-in page asks for a mobile number first and texts a 6-digit code; the email link stays as the backup ("Email me a link instead"). Until texting is set up, the page tells people to use the email link. To turn texting on:

1. In Twilio, create a **Verify** service (Verify → Services → Create, name it "Bill Ready"). Verify sends from Twilio's own registered numbers, so no A2P 10DLC or toll-free registration is needed. Cost is about $0.05 per successful sign-in plus about $0.0083 per text in the US.
2. In Supabase, **Authentication → Providers → Phone**: turn it on, pick **Twilio Verify**, and paste the Account SID, Auth Token and Verify Service SID.
3. In Supabase, **Authentication → Rate Limits**: raise "SMS messages sent per hour" from its low default to fit your number of contractors.

A number signs in only to the account it's on. People who sign in by email add their number under **Settings → Ways to sign in** (a code confirms it); a number with no account gets a choice to create one or use the email link, so nobody ends up with a second, empty account by accident. Tests use a pretend texting service (`src/lib/phone-auth/mock.ts`, `/api/test/phone`), so nothing is sent.

### Stripe

1. Turn on **Connect** in the Stripe dashboard and choose Express accounts.
2. Turn on **ACH Direct Debit** under Settings → Payment methods (customers pay by bank transfer only; Checkout asks for `us_bank_account` with instant bank sign-in).
3. Create a webhook endpoint at `https://your-domain/api/stripe/webhook` listening for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed` and `account.updated`. The two `async_payment` events are how a bank transfer clears or fails days later; without them invoices stay pending. Tick "Listen to events on Connected accounts" for `account.updated`.
4. Put the signing secret in `STRIPE_WEBHOOK_SECRET`.

Locally: `stripe listen --forward-to localhost:3000/api/stripe/webhook`.

## Tests

```bash
npm run lint && npm run typecheck
npm run test:unit   # vitest: money math, QBO export shape, webhook handler (idempotency, partials)
npm run test:e2e    # playwright: full user flow on a Pixel-7 viewport, Stripe + email mocked
```

E2E runs the real production build with `BILLREADY_TEST_MODE=1`, which swaps in an in-memory store, a mock Stripe Checkout, and captured email — no network, no keys, deterministic. The mock checkout posts the same webhook payload Stripe would, so the real handler is exercised. CI (`.github/workflows/ci.yml`) runs all of this on every push and PR.

`npm run dev:test` starts the dev server in that same mode for clicking around without any accounts.

## Deploy (Vercel)

Import the repo, set the env vars above (production Stripe keys only when you're ready), and point `NEXT_PUBLIC_APP_URL` at the Vercel domain. Then update the Stripe webhook endpoint and Supabase redirect URL to match.

## Roadmap (not in v1)

1. Bulk import of old invoices/PDFs to seed the customer list
2. Stripe Billing for a paid tier
3. QBO API sync (OAuth) instead of CSV
4. Crew accounts, estimates → invoices, text-message reminders
