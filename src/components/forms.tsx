"use client";

import { useSyncExternalStore } from "react";
import { useFormStatus } from "react-dom";
import type { ActionResult } from "@/app/actions";
import { useT } from "@/i18n/client";

/** True once React has taken over the page (tests and screen readers wait for it before tapping). */
export function useHydrated() {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

export function SubmitButton({
  children,
  pendingText,
  className = "btn-primary w-full",
  name,
  value,
  formNoValidate,
  disabled,
}: {
  children: React.ReactNode;
  pendingText?: string;
  className?: string;
  /** With several buttons in one form: which one was tapped arrives as name=value. */
  name?: string;
  value?: string;
  formNoValidate?: boolean;
  disabled?: boolean;
}) {
  const { pending, data } = useFormStatus();
  const t = useT();
  // Lets tests (and screen readers) know the form is interactive; avoids submitting before hydration.
  const hydrated = useHydrated();
  // Only the button that was tapped says "Sending…"; the others just wait.
  const mine = pending && (!name || data?.get(name) === value);
  return (
    <button
      type="submit"
      className={className}
      disabled={pending || disabled}
      name={name}
      value={value}
      formNoValidate={formNoValidate}
      data-hydrated={hydrated ? "true" : undefined}
    >
      {mine ? (pendingText ?? t.common.saving) : children}
    </button>
  );
}

export function FormMessage({ result }: { result: ActionResult | null }) {
  if (!result) return null;
  if (result.ok)
    return result.message ? (
      <p role="status" className="callout">
        {result.message}
      </p>
    ) : null;
  return (
    <p role="alert" className="callout callout-error">
      {result.error}
    </p>
  );
}
