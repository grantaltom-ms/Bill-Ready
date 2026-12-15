/** Password rules and Supabase error mapping: no server imports, so unit tests and screens can use them. */

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 72; // Supabase (bcrypt) ignores anything past 72 bytes

export type PasswordError =
  | "invalid_email"
  | "too_short"
  | "too_long"
  | "wrong"
  | "not_confirmed"
  | "same_password"
  | "weak"
  | "needs_recent_sign_in"
  | "rate_limit"
  | "failed";


/** The password rules we check before asking Supabase (it has its own minimum too). */
export function checkNewPassword(password: string): PasswordError | null {
  if (password.length < MIN_PASSWORD_LENGTH) return "too_short";
  if (new TextEncoder().encode(password).length > MAX_PASSWORD_LENGTH) return "too_long";
  return null;
}

/** Map a Supabase auth error to something a contractor can act on. */
export function passwordErrorFrom(error: { code?: string; message?: string; status?: number }): PasswordError {
  const code = error.code ?? "";
  const m = (error.message ?? "").toLowerCase();
  if (code === "invalid_credentials" || m.includes("invalid login credentials")) return "wrong";
  if (code === "email_not_confirmed" || m.includes("email not confirmed")) return "not_confirmed";
  if (code === "same_password" || m.includes("different from the old password")) return "same_password";
  if (code === "weak_password" || m.includes("password should")) return "weak";
  if (code === "reauthentication_needed" || code === "reauthentication_not_valid") return "needs_recent_sign_in";
  if (code.startsWith("over_") || m.includes("rate limit") || m.includes("for security purposes") || error.status === 429) {
    return "rate_limit";
  }
  if (code === "email_address_invalid" || (m.includes("invalid") && m.includes("email"))) return "invalid_email";
  return "failed";
}
