"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { fmtMoney } from "@/lib/money";

/**
 * Only rendered in BILLREADY_TEST_MODE. Stands in for Stripe's hosted Checkout page with a bank
 * transfer: clicking "Pay" posts the same webhook Stripe would when a transfer has started but not
 * cleared (payment_status "unpaid"), so the e2e test exercises the real handler. Tests then post
 * checkout.session.async_payment_succeeded / _failed to settle it, as Stripe does days later.
 */
export function MockCheckout({ invoiceId, amount, token }: { invoiceId: string; amount: number; token: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const pay = async () => {
    setBusy(true);
    const evt = {
      id: `evt_mock_${Date.now()}`,
      type: "checkout.session.completed",
      data: {
        object: {
          id: `cs_mock_${Date.now()}`,
          payment_status: "unpaid",
          payment_method_types: ["us_bank_account"],
          amount_total: Math.round(amount * 100),
          payment_intent: `pi_mock_${invoiceId.slice(0, 8)}_${Date.now()}`,
          metadata: { invoice_id: invoiceId },
        },
      },
    };
    await fetch("/api/stripe/webhook", { method: "POST", body: JSON.stringify(evt), headers: { "content-type": "application/json" } });
    router.push(`/pay/${token}?paid=1`);
    router.refresh();
  };
  return (
    <div className="card mt-4 border-dashed" data-testid="mock-checkout">
      <p className="text-sm font-semibold">Test checkout (Stripe stand-in)</p>
      <p className="text-xs text-muted">Bank transfer from a test checking account. No real money moves.</p>
      <button className="btn-primary mt-3 w-full" onClick={pay} disabled={busy}>
        {busy ? "Paying…" : `Pay ${fmtMoney(amount)}`}
      </button>
    </div>
  );
}
