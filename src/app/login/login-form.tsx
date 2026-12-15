"use client";

import { useActionState, useState } from "react";
import { sendMagicLink, type ActionResult } from "@/app/actions";
import { phoneLoginAction, type PhoneLoginState } from "@/app/phone-actions";
import { passwordLoginAction, type PasswordLoginState } from "@/app/password-actions";
import { FormMessage, SubmitButton, useHydrated } from "@/components/forms";
import { PhoneError, ResendButton } from "@/components/phone-code";
import { useT } from "@/i18n/client";
import { maskUsPhone } from "@/lib/phone-auth/phone";

export type Method = "phone" | "email" | "password";

/** Sign in with a texted code (first choice), an emailed link, or an email and password. */
export function LoginForm({ initialError, method, next }: { initialError: string | null; method: Method; next: string }) {
  const [current, setCurrent] = useState<Method>(method);
  const t = useT();
  const intro = { phone: t.auth.intro, email: t.auth.introEmail, password: t.auth.introPassword }[current];
  const others = (["phone", "email", "password"] as const).filter((m) => m !== current);
  const label = { phone: t.auth.usePhone, email: t.auth.useEmail, password: t.auth.usePassword };
  return (
    <>
      <p className="mt-1 text-sm text-muted">{intro}</p>
      {current === "phone" ? <PhoneLogin next={next} onUseEmail={() => setCurrent("email")} /> : null}
      {current === "email" ? <EmailLogin initialError={initialError} /> : null}
      {current === "password" ? <PasswordLogin next={next} /> : null}
      {others.map((m) => (
        <SwitchMethod key={m} onClick={() => setCurrent(m)}>
          {label[m]}
        </SwitchMethod>
      ))}
    </>
  );
}

function PasswordLogin({ next }: { next: string }) {
  const [state, action] = useActionState<PasswordLoginState, FormData>(passwordLoginAction, { mode: "signin", n: 0 });
  const t = useT();
  const p = t.auth.password;
  const signup = state.mode === "signup";
  const error = state.error ? p.errors[state.error] : null;
  const notice = state.notice === "check_email" ? p.checkEmail : state.notice === "reset_sent" ? p.resetSent : null;
  return (
    <form key={state.n} action={action} className="mt-6 space-y-4">
      <input type="hidden" name="next" value={next} />
      {signup ? <p className="text-sm">{p.createIntro}</p> : null}
      <div>
        <label htmlFor="pw-email">{t.auth.email}</label>
        <input
          id="pw-email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete={signup ? "email" : "username"}
          required
          defaultValue={state.email ?? ""}
          placeholder={t.auth.emailPlaceholder}
        />
      </div>
      <div>
        <label htmlFor="pw-password">{signup ? p.newLabel : p.label}</label>
        <input
          id="pw-password"
          name="password"
          type="password"
          autoComplete={signup ? "new-password" : "current-password"}
          required
          minLength={signup ? 8 : undefined}
          maxLength={72}
          autoFocus={Boolean(state.email) && !notice}
        />
        {signup ? <p className="mt-1 text-xs text-muted">{p.rule}</p> : null}
      </div>
      {notice ? (
        <p role="status" className="callout">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="callout callout-error">
          {error}
        </p>
      ) : null}
      {/* First button = what the Enter key does. */}
      {signup ? (
        <>
          <SubmitButton name="intent" value="signup" pendingText={p.creating}>
            {p.create}
          </SubmitButton>
          <SubmitButton name="intent" value="to_signin" formNoValidate className="btn-ghost w-full">
            {p.toSignin}
          </SubmitButton>
        </>
      ) : (
        <>
          <SubmitButton name="intent" value="signin" pendingText={p.signingIn}>
            {p.signIn}
          </SubmitButton>
          <SubmitButton name="intent" value="forgot" formNoValidate className="btn-secondary w-full" pendingText={t.auth.sending}>
            {p.forgot}
          </SubmitButton>
          <SubmitButton name="intent" value="to_signup" formNoValidate className="btn-ghost w-full">
            {p.toSignup}
          </SubmitButton>
        </>
      )}
    </form>
  );
}

function SwitchMethod({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  const hydrated = useHydrated();
  return (
    <button
      type="button"
      className="btn-ghost mt-3 w-full"
      onClick={onClick}
      data-hydrated={hydrated ? "true" : undefined}
    >
      {children}
    </button>
  );
}

function EmailLogin({ initialError }: { initialError: string | null }) {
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

function PhoneLogin({ next, onUseEmail }: { next: string; onUseEmail: () => void }) {
  const [state, action] = useActionState<PhoneLoginState, FormData>(phoneLoginAction, { step: "phone" });
  const t = useT();
  const p = t.auth.phone;

  if (state.step === "code") {
    return (
      <form action={action} className="mt-6 space-y-4">
        <input type="hidden" name="phone" value={state.phone} />
        <input type="hidden" name="purpose" value={state.purpose} />
        <input type="hidden" name="next" value={next} />
        <p className="text-sm">{p.codeSentTo(maskUsPhone(state.phone))}</p>
        <div>
          <label htmlFor="code">{p.codeLabel}</label>
          <input
            key={state.sentAt}
            id="code"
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
        {/* First button = what the Enter key does. */}
        <SubmitButton name="intent" value="verify" pendingText={p.checking}>
          {p.signIn}
        </SubmitButton>
        <ResendButton key={state.sentAt} seconds={state.resendIn} label={p.resend} waitLabel={p.resendIn} pendingText={t.auth.sending} />
        <SubmitButton name="intent" value="restart" formNoValidate className="btn-ghost w-full">
          {p.otherNumber}
        </SubmitButton>
      </form>
    );
  }

  if (state.step === "no_account") {
    return (
      <form action={action} className="mt-6 space-y-4">
        <input type="hidden" name="phone" value={state.phone} />
        <input type="hidden" name="next" value={next} />
        <div className="callout callout-warn">
          <p className="font-medium">{p.noAccountTitle}</p>
          <p className="mt-1 text-sm">{p.noAccountBody}</p>
        </div>
        <PhoneError error={state.error} />
        <SubmitButton name="intent" value="create" pendingText={t.auth.sending}>
          {p.createAccount}
        </SubmitButton>
        <button type="button" className="btn-secondary w-full" onClick={onUseEmail}>
          {p.haveAccount}
        </button>
        <SubmitButton name="intent" value="restart" formNoValidate className="btn-ghost w-full">
          {p.otherNumber}
        </SubmitButton>
      </form>
    );
  }

  return (
    <form action={action} className="mt-6 space-y-4">
      <input type="hidden" name="next" value={next} />
      <div>
        <label htmlFor="phone">{p.label}</label>
        <input id="phone" name="phone" type="tel" inputMode="tel" autoComplete="tel-national" required placeholder={p.placeholder} />
      </div>
      <PhoneError error={state.error} />
      <SubmitButton name="intent" value="send" pendingText={t.auth.sending}>
        {p.sendCode}
      </SubmitButton>
      <p className="text-xs text-muted">{p.textingCosts}</p>
    </form>
  );
}
