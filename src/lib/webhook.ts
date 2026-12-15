import type Stripe from "stripe";
import type { Store } from "@/lib/db";
import { round2 } from "@/lib/money";
import { recordActivity } from "@/lib/activity";

/**
 * Pure webhook handler: given a Stripe event and a store, apply it.
 * Kept free of HTTP so it can be unit-tested directly.
 */
export async function handleStripeEvent(event: Stripe.Event, store: Store): Promise<{ handled: boolean; note: string }> {
  const fresh = await store.recordStripeEvent(event.id, event.type);
  if (!fresh) return { handled: false, note: "duplicate event" };

  switch (event.type) {
    case "checkout.session.completed": {
      // The customer finished Stripe's page. A card would be paid now; a bank transfer is only
      // started ("unpaid") and clears days later via async_payment_succeeded / _failed.
      const session = event.data.object as Stripe.Checkout.Session;
      const invoiceId = session.metadata?.invoice_id;
      if (!invoiceId) return { handled: false, note: "no invoice_id in metadata" };
      if (session.payment_status === "paid") return recordCleared(session, invoiceId, store);
      if (session.payment_status !== "unpaid") return { handled: false, note: `payment_status=${session.payment_status}` };
      const inv = await store.getInvoiceAdmin(invoiceId);
      if (!inv) return { handled: false, note: "invoice not found" };
      // Events can arrive out of order: if this transfer already cleared, don't mark it pending.
      const pi = paymentIntentId(session);
      if (pi && inv.payments.some((p) => p.stripe_payment_intent_id === pi)) {
        return { handled: false, note: "transfer already cleared" };
      }
      await store.setBankPaymentAdmin(invoiceId, { status: "processing", amount: centsToDollars(session.amount_total) });
      await recordActivity(store, inv, "payment_started", { amount: centsToDollars(session.amount_total) });
      return { handled: true, note: "bank transfer processing" };
    }
    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object as Stripe.Checkout.Session;
      const invoiceId = session.metadata?.invoice_id;
      if (!invoiceId) return { handled: false, note: "no invoice_id in metadata" };
      return recordCleared(session, invoiceId, store);
    }
    case "checkout.session.async_payment_failed": {
      const session = event.data.object as Stripe.Checkout.Session;
      const invoiceId = session.metadata?.invoice_id;
      if (!invoiceId) return { handled: false, note: "no invoice_id in metadata" };
      const inv = await store.getInvoiceAdmin(invoiceId);
      if (!inv) return { handled: false, note: "invoice not found" };
      const pi = paymentIntentId(session);
      if (pi && inv.payments.some((p) => p.stripe_payment_intent_id === pi)) {
        return { handled: false, note: "transfer already cleared" };
      }
      await store.setBankPaymentAdmin(invoiceId, {
        status: "failed",
        amount: centsToDollars(session.amount_total),
        note: "The bank transfer didn't go through.",
      });
      await recordActivity(store, inv, "payment_failed", { amount: centsToDollars(session.amount_total) });
      return { handled: true, note: "bank transfer failed" };
    }
    case "account.updated": {
      const acct = event.data.object as Stripe.Account;
      const contractorId = acct.metadata?.contractor_id;
      if (!contractorId) return { handled: false, note: "no contractor_id" };
      await store.updateContractorAdmin(contractorId, {
        stripe_account_id: acct.id,
        stripe_onboarded: Boolean(acct.charges_enabled && acct.details_submitted),
      });
      return { handled: true, note: "account status updated" };
    }
    default:
      return { handled: false, note: `ignored ${event.type}` };
  }
}

function paymentIntentId(session: Stripe.Checkout.Session): string | null {
  return typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id ?? null;
}

function centsToDollars(cents: number | null | undefined): number | null {
  return cents ? round2(cents / 100) : null;
}

/** Money arrived: record it as a payment (dedupes by payment intent) and clear any pending transfer. */
async function recordCleared(session: Stripe.Checkout.Session, invoiceId: string, store: Store) {
  const banked = (session.payment_method_types ?? ["us_bank_account"]).includes("us_bank_account");
  const inv = await store.getInvoiceAdmin(invoiceId);
  if (!inv) return { handled: false, note: "invoice not found" };
  const pi = paymentIntentId(session);
  const alreadyRecorded = Boolean(pi && inv.payments.some((x) => x.stripe_payment_intent_id === pi));
  const p = await store.addPaymentAdmin(invoiceId, {
    amount: round2((session.amount_total ?? 0) / 100),
    method: banked ? "ach" : "card",
    stripe_payment_intent_id: pi,
    note: banked ? "Paid online by bank transfer" : "Paid online via Stripe",
  });
  if (!p) return { handled: false, note: "invoice not found" };
  await store.setBankPaymentAdmin(invoiceId, { status: null });
  if (!alreadyRecorded) await recordActivity(store, inv, "payment_received", { amount: p.amount, detail: p.method });
  return { handled: true, note: "payment recorded" };
}
