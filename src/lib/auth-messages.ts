import { en, type Messages } from "@/i18n/messages/en";

/** Turn Supabase auth errors into something a contractor can act on, in their language (English by default). */
export function friendlyAuthError(message: string, t: Messages = en): string {
  const m = message.toLowerCase();
  if (m.includes("rate limit") || m.includes("for security purposes")) return t.auth.errors.rateLimit;
  if (m.includes("invalid") && m.includes("email")) return t.auth.errors.badEmail;
  return message;
}

/** Messages for /login?error=… after a failed magic-link click, in the contractor's language (English by default). */
export function loginErrorMessage(code: string | undefined, t: Messages = en): string | null {
  if (!code) return null;
  if (code === "link") return t.auth.errors.linkFailed;
  return t.auth.errors.signInFailed;
}
