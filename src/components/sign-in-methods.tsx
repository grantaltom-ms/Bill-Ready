"use client";

import { useActionState, useState } from "react";
import { addEmailAction, linkPhoneAction, type AddEmailState, type LinkPhoneState } from "@/app/phone-actions";
import { SubmitButton, useHydrated } from "@/components/forms";
import { PhoneError, ResendButton } from "@/components/phone-code";
import { useT } from "@/i18n/client";
import { formatUsPhone, maskUsPhone } from "@/lib/phone-auth/phone";

/** Settings → "Ways to sign in": the texted-code number and the backup email. */
export function SignInMethods({ phone, email }: { phone: string | null; email: string | null }) {
  const t = useT();
  const m = t.auth.methods;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">{m.hint}</p>
      <div data-testid="sign-in-phone">
        <p className="text-sm text-muted">{m.phoneLabel}</p>
        <p className="font-medium">{phone ? formatUsPhone(phone) : m.none}</p>
        <PhoneSetup hasPhone={Boolean(phone)} />
      </div>
      <div data-testid="sign-in-email">
        <p className="text-sm text-muted">{m.emailLabel}</p>
        <p className="font-medium break-all">{email ?? m.none}</p>
        {email ? null : <AddEmail />}
      </div>
    </div>
  );
}

function PhoneSetup({ hasPhone }: { hasPhone: boolean }) {
  const [state, action] = useActionState<LinkPhoneState, FormData>(linkPhoneAction, { step: "idle" });
  const [open, setOpen] = useState(false);
  const hydrated = useHydrated();
  const t = useT();
  const m = t.auth.methods;
  const p = t.auth.phone;

  if (state.step === "code") {
    return (
      <form action={action} className="mt-3 space-y-3">
        <input type="hidden" name="phone" value={state.phone} />
        <p className="text-sm">{p.codeSentTo(maskUsPhone(state.phone))}</p>
        <div>
          <label htmlFor="link-code">{p.codeLabel}</label>
          <input
            id="link-code"
            name="code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={9}
            required
            autoFocus
            className="font-mono text-lg tracking-widest"
          />
        </div>
        {state.resent && !state.error ? (
          <p role="status" className="callout">
            {p.newCodeSent}
          </p>
        ) : null}
        <PhoneError error={state.error} />
        <SubmitButton name="intent" value="verify" pendingText={p.checking}>
          {m.confirm}
        </SubmitButton>
        <ResendButton key={state.sentAt} seconds={state.resendIn} label={p.resend} waitLabel={p.resendIn} pendingText={t.auth.sending} />
        <SubmitButton name="intent" value="cancel" formNoValidate className="btn-ghost w-full">
          {m.cancel}
        </SubmitButton>
      </form>
    );
  }

  const showForm = open || Boolean(state.error);
  return (
    <div className="mt-2 space-y-3">
      {state.saved ? (
        <p role="status" className="callout">
          {m.phoneSaved}
        </p>
      ) : null}
      {showForm ? (
        <form action={action} className="space-y-3">
          <div>
            <label htmlFor="link-phone">{p.label}</label>
            <input id="link-phone" name="phone" type="tel" inputMode="tel" autoComplete="tel-national" required placeholder={p.placeholder} />
          </div>
          <PhoneError error={state.error} />
          <SubmitButton name="intent" value="send" pendingText={t.auth.sending}>
            {m.sendCode}
          </SubmitButton>
          <p className="text-xs text-muted">{p.textingCosts}</p>
        </form>
      ) : (
        <button
          type="button"
          className="btn-secondary w-full"
          onClick={() => setOpen(true)}
          data-hydrated={hydrated ? "true" : undefined}
        >
          {hasPhone ? m.changePhone : m.addPhone}
        </button>
      )}
    </div>
  );
}

function AddEmail() {
  const [state, action] = useActionState<AddEmailState, FormData>(addEmailAction, null);
  const t = useT();
  const m = t.auth.methods;
  if (state?.ok) {
    return (
      <p role="status" className="callout mt-2">
        {m.emailSent}
      </p>
    );
  }
  const error = state && !state.ok ? { invalid: m.emailInvalid, taken: m.emailTaken, failed: t.auth.phone.errors.failed }[state.error] : null;
  return (
    <form action={action} className="mt-2 space-y-3">
      <div>
        <label htmlFor="add-email">{m.addEmail}</label>
        <input id="add-email" name="email" type="email" inputMode="email" autoComplete="email" required placeholder={t.auth.emailPlaceholder} />
      </div>
      {error ? (
        <p role="alert" className="callout callout-error">
          {error}
        </p>
      ) : null}
      <SubmitButton className="btn-secondary w-full" pendingText={t.auth.sending}>
        {m.saveEmail}
      </SubmitButton>
    </form>
  );
}
