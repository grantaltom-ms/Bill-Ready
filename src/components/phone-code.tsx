"use client";

import { useEffect, useState } from "react";
import { SubmitButton } from "@/components/forms";
import { useT } from "@/i18n/client";
import { phoneErrorText } from "@/lib/phone-auth/messages";
import type { PhoneAuthError } from "@/lib/phone-auth/errors";

export function PhoneError({ error }: { error?: PhoneAuthError }) {
  const t = useT();
  if (!error) return null;
  return (
    <p role="alert" className="callout callout-error">
      {phoneErrorText(t, error)}
    </p>
  );
}

/**
 * "Text me a new code" button. It counts down before it turns on, so people don't
 * burn through texts. Give it a `key` that changes each time a new code goes out.
 */
export function ResendButton({ seconds, label, waitLabel, pendingText }: {
  seconds: number;
  label: string;
  waitLabel: (seconds: number) => string;
  pendingText: string;
}) {
  // Counted from the clock, not by ticks, so a phone that slept or a background tab stays right.
  const [total] = useState(Math.max(0, Math.round(seconds)));
  const [left, setLeft] = useState(total);
  useEffect(() => {
    const start = Date.now();
    const id = setInterval(() => setLeft(Math.max(0, total - Math.floor((Date.now() - start) / 1000))), 1000);
    return () => clearInterval(id);
  }, [total]);
  return (
    <SubmitButton
      name="intent"
      value="resend"
      formNoValidate
      disabled={left > 0}
      className="btn-secondary w-full"
      pendingText={pendingText}
    >
      {left > 0 ? waitLabel(left) : label}
    </SubmitButton>
  );
}
