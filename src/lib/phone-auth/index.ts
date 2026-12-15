import { isTestMode } from "@/lib/mode";
import { supabaseServer } from "@/lib/supabase/server";
import { phoneAuthErrorFrom, type PhoneAuthError } from "./errors";
import { phoneOtpMock, type Purpose } from "./mock";

export type { PhoneAuthError, PhoneAuthErrorKind } from "./errors";
export type { Purpose } from "./mock";

type Sent = { ok: true } | { ok: false; error: PhoneAuthError };
type Verified = { ok: true; userId: string } | { ok: false; error: PhoneAuthError };

/**
 * Text a 6-digit code to `phone` (E.164).
 * - login: only if an account already signs in with this number (never creates one by accident,
 *   so a contractor who signs in by email doesn't end up with a second, empty account)
 * - signup: create a new account for this number
 * - link: add this number to the signed-in account (Settings), so it can sign in by text
 *
 * Supabase sends the text through its phone provider (Twilio Verify). In test mode, a mock.
 */
export async function sendPhoneCode(phone: string, purpose: Purpose, userId?: string): Promise<Sent> {
  if (isTestMode) return phoneOtpMock().send(phone, purpose, userId);
  try {
    const sb = await supabaseServer();
    const { error } =
      purpose === "link"
        ? await sb.auth.updateUser({ phone })
        : await sb.auth.signInWithOtp({ phone, options: { shouldCreateUser: purpose === "signup", channel: "sms" } });
    if (error) {
      console.error(`[phone-auth] send (${purpose}) failed:`, error.code ?? "", error.message);
      return { ok: false, error: phoneAuthErrorFrom(error) };
    }
    return { ok: true };
  } catch (err) {
    console.error("[phone-auth] send threw:", err);
    return { ok: false, error: { kind: "failed" } };
  }
}

/** Check the code. login/signup sign this browser in; link confirms the number on the account. */
export async function verifyPhoneCode(phone: string, code: string, purpose: Purpose, userId?: string): Promise<Verified> {
  if (isTestMode) {
    const r = phoneOtpMock().verify(phone, code, purpose, userId);
    return r.ok ? { ok: true, userId: r.userId } : r;
  }
  try {
    const sb = await supabaseServer();
    const { data, error } = await sb.auth.verifyOtp({ phone, token: code, type: purpose === "link" ? "phone_change" : "sms" });
    if (error || !data.user) {
      if (error) console.error(`[phone-auth] verify (${purpose}) failed:`, error.code ?? "", error.message);
      return { ok: false, error: phoneAuthErrorFrom(error) };
    }
    return { ok: true, userId: data.user.id };
  } catch (err) {
    console.error("[phone-auth] verify threw:", err);
    return { ok: false, error: { kind: "failed" } };
  }
}
