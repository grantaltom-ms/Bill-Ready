"use client";

import { useActionState } from "react";
import { startStripeOnboarding, type ActionResult } from "@/app/actions";
import { useT } from "@/i18n/client";

export function ConnectStripe({ label }: { label: string }) {
  const t = useT();
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(
    async () => (await startStripeOnboarding()) ?? null,
    null,
  );
  return (
    <form action={action} className="space-y-2">
      <button className="btn-primary w-full" disabled={pending} data-testid="connect-stripe">
        {pending ? t.settings.openingStripe : label}
      </button>
      {state && !state.ok ? (
        <p className="text-sm text-danger" data-testid="stripe-error">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
