/**
 * US mobile numbers for text sign-in. Contractors type numbers every which way
 * ("(206) 555-0123", "206.555.0123", "+1 206 555 0123"); Supabase wants E.164 ("+12065550123").
 */

/** "+12065550123" for a valid 10-digit US number (with or without a leading 1), else null. */
export function normalizeUsPhone(input: string | null | undefined): string | null {
  if (!input) return null;
  const trimmed = input.trim();
  // Letters mean it isn't a phone number (an email typed in the wrong box, say).
  if (/[a-z@]/i.test(trimmed)) return null;
  let digits = trimmed.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  if (digits.length !== 10) return null;
  // North American numbering: area code and exchange can't start with 0 or 1.
  if (/^[01]/.test(digits) || /^[01]/.test(digits.slice(3))) return null;
  return `+1${digits}`;
}

/** Supabase stores phones without the "+" ("12065550123"). Back to E.164, or null. */
export function fromSupabasePhone(stored: string | null | undefined): string | null {
  if (!stored) return null;
  return normalizeUsPhone(stored.startsWith("+") ? stored : `+${stored}`);
}

/** "(206) 555-0123" for showing a number back to its owner. */
export function formatUsPhone(e164: string): string {
  const d = e164.replace(/\D/g, "").slice(-10);
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}

/** "(•••) •••-0123" for saying where a code went without showing the whole number. */
export function maskUsPhone(e164: string): string {
  return `(•••) •••-${e164.replace(/\D/g, "").slice(-4)}`;
}

/** A sign-in code is exactly 6 digits; people paste it with spaces or dashes. */
export function cleanCode(input: string | null | undefined): string | null {
  const digits = (input ?? "").replace(/[\s-]/g, "");
  return /^\d{6}$/.test(digits) ? digits : null;
}
