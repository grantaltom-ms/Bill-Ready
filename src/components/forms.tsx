"use client";

import { useSyncExternalStore } from "react";
import { useFormStatus } from "react-dom";
import type { ActionResult } from "@/app/actions";
import { useT } from "@/i18n/client";

export function SubmitButton({
  children,
  pendingText,
  className = "btn-primary w-full",
}: {
  children: React.ReactNode;
  pendingText?: string;
  className?: string;
}) {
  const { pending } = useFormStatus();
  const t = useT();
  // Lets tests (and screen readers) know the form is interactive; avoids submitting before hydration.
  const hydrated = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  return (
    <button type="submit" className={className} disabled={pending} data-hydrated={hydrated ? "true" : undefined}>
      {pending ? (pendingText ?? t.common.saving) : children}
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
