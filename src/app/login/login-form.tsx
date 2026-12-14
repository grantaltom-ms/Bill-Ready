"use client";

import { useActionState } from "react";
import { sendMagicLink, type ActionResult } from "@/app/actions";
import { FormMessage, SubmitButton } from "@/components/forms";
import { useT } from "@/i18n/client";

export function LoginForm({ initialError }: { initialError: string | null }) {
  const [result, action] = useActionState<ActionResult | null, FormData>(sendMagicLink, null);
  const t = useT();
  return (
    <form action={action} className="mt-6 space-y-4">
      <div>
        <label htmlFor="email">{t.auth.email}</label>
        <input id="email" name="email" type="email" inputMode="email" autoComplete="email" required placeholder={t.auth.emailPlaceholder} />
      </div>
      <FormMessage result={result ?? (initialError ? { ok: false, error: initialError } : null)} />
      <SubmitButton pendingText={t.auth.sending}>{t.auth.sendLink}</SubmitButton>
    </form>
  );
}
