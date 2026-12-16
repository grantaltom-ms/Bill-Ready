import { isTestMode } from "@/lib/db";
import { supabaseServer } from "@/lib/supabase/server";

/**
 * Sign in with an email and password (beside the texted code and the emailed link).
 * Test mode keeps passwords in memory; real mode is Supabase's email + password sign-in.
 * Screens get back an error *kind* and word it in the contractor's language.
 */

import { checkNewPassword, passwordErrorFrom, type PasswordError } from "./rules";

export { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, checkNewPassword, passwordErrorFrom, type PasswordError } from "./rules";
export type PasswordResult = { ok: true } | { ok: false; error: PasswordError };

// ---------- test mode stand-in

type MockState = { passwords: Map<string, string>; resetEmails: string[]; confirmEmails: string[] };
const g = globalThis as unknown as { __billReadyPasswordMock?: MockState };

export function passwordMock(): MockState {
  g.__billReadyPasswordMock ??= { passwords: new Map(), resetEmails: [], confirmEmails: [] };
  return g.__billReadyPasswordMock;
}
export function resetPasswordMock() {
  g.__billReadyPasswordMock = { passwords: new Map(), resetEmails: [], confirmEmails: [] };
}
const key = (email: string) => email.trim().toLowerCase();

// ---------- the four things a contractor can do

export async function signInWithPassword(email: string, password: string): Promise<PasswordResult> {
  if (isTestMode) {
    const saved = passwordMock().passwords.get(key(email));
    return saved !== undefined && saved === password ? { ok: true } : { ok: false, error: "wrong" };
  }
  const sb = await supabaseServer();
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) {
    console.error("[auth] password sign-in failed:", error.code ?? "", error.message);
    return { ok: false, error: passwordErrorFrom(error) };
  }
  return { ok: true };
}

/** New account. Usually Supabase emails a confirmation link first (signedIn false). */
export async function signUpWithPassword(
  email: string,
  password: string,
  callbackUrl: string,
): Promise<{ ok: true; signedIn: boolean } | { ok: false; error: PasswordError }> {
  const rule = checkNewPassword(password);
  if (rule) return { ok: false, error: rule };
  if (isTestMode) {
    const mock = passwordMock();
    // Like Supabase: an email that already has an account gets the same answer, and nothing changes.
    if (!mock.passwords.has(key(email))) mock.passwords.set(key(email), password);
    mock.confirmEmails.push(key(email));
    return { ok: true, signedIn: false };
  }
  const sb = await supabaseServer();
  const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: callbackUrl } });
  if (error) {
    console.error("[auth] password sign-up failed:", error.code ?? "", error.message);
    return { ok: false, error: passwordErrorFrom(error) };
  }
  return { ok: true, signedIn: Boolean(data.session) };
}

/** Email a link that signs them in and opens Settings to choose a new password. */
export async function sendPasswordReset(email: string, callbackUrl: string): Promise<PasswordResult> {
  if (isTestMode) {
    passwordMock().resetEmails.push(key(email));
    return { ok: true };
  }
  const sb = await supabaseServer();
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: callbackUrl });
  if (error) {
    console.error("[auth] password reset email failed:", error.code ?? "", error.message);
    const kind = passwordErrorFrom(error);
    // Never say whether an account exists; only rate limits and bad addresses are worth telling them.
    if (kind === "rate_limit" || kind === "invalid_email") return { ok: false, error: kind };
  }
  return { ok: true };
}

/** Set or change the signed-in account's password. */
export async function setPassword(email: string | null, password: string): Promise<PasswordResult> {
  const rule = checkNewPassword(password);
  if (rule) return { ok: false, error: rule };
  if (isTestMode) {
    if (email) passwordMock().passwords.set(key(email), password);
    return { ok: true };
  }
  const sb = await supabaseServer();
  const { error } = await sb.auth.updateUser({ password });
  if (error) {
    console.error("[auth] set password failed:", error.code ?? "", error.message);
    return { ok: false, error: passwordErrorFrom(error) };
  }
  return { ok: true };
}
