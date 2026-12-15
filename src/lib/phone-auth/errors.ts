/**
 * What can go wrong with a texted sign-in code, as a small fixed list. The sign-in screen turns
 * each kind into plain words in the contractor's language (see auth.phone.errors).
 */
export type PhoneAuthError =
  | { kind: "invalid_phone" }
  | { kind: "invalid_code" }
  | { kind: "no_account" } // no account has this number yet (signing in, not signing up)
  | { kind: "wait"; seconds: number } // asked for a new code too soon
  | { kind: "too_many_texts" } // too many codes to this number lately
  | { kind: "bad_code" } // wrong, used or expired code
  | { kind: "too_many_tries" } // too many wrong codes
  | { kind: "phone_taken" } // another account already signs in with this number
  | { kind: "not_ready" } // texting isn't set up on the server yet
  | { kind: "failed" };

export type PhoneAuthErrorKind = PhoneAuthError["kind"];

/** Shape of a Supabase AuthError we look at (supabase-js puts the machine code on `code`). */
type AuthErrorLike = { message?: string; code?: string; status?: number } | null | undefined;

/** Map a Supabase Auth error from signInWithOtp / verifyOtp / updateUser to one of our kinds. */
export function phoneAuthErrorFrom(error: AuthErrorLike): PhoneAuthError {
  const code = (error?.code ?? "").toLowerCase();
  const m = (error?.message ?? "").toLowerCase();

  const wait = m.match(/after (\d+) seconds?/);
  if (wait) return { kind: "wait", seconds: Number(wait[1]) };

  if (code === "otp_disabled" || m.includes("signups not allowed")) return { kind: "no_account" };
  if (code === "over_sms_send_rate_limit" || m.includes("sms rate limit")) return { kind: "too_many_texts" };
  if (code === "over_request_rate_limit" || error?.status === 429) return { kind: "too_many_tries" };
  if (code === "otp_expired" || (m.includes("token") && (m.includes("expired") || m.includes("invalid"))))
    return { kind: "bad_code" };
  if (code === "phone_exists" || (m.includes("phone") && (m.includes("already") || m.includes("exists"))))
    return { kind: "phone_taken" };
  if (
    code === "phone_provider_disabled" ||
    code === "sms_send_failed" ||
    m.includes("unsupported phone provider") ||
    m.includes("sms provider") ||
    m.includes("error sending") ||
    m.includes("disabled for phone")
  )
    return { kind: "not_ready" };
  if (code === "validation_failed" && m.includes("phone")) return { kind: "invalid_phone" };
  return { kind: "failed" };
}
