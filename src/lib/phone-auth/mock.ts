import { randomInt } from "node:crypto";
import type { PhoneAuthError } from "./errors";

/**
 * Test-mode stand-in for Supabase phone sign-in + the texting service (Twilio). Nothing is sent:
 * codes land in an outbox the e2e tests read. It behaves like the real thing where that matters
 * to a contractor: a new code replaces the old one, codes expire, a used code can't be reused,
 * there's a wait between texts, and too many wrong codes or too many texts are refused.
 */

export const CODE_TTL_SECONDS = 10 * 60; // Twilio Verify's default
export const RESEND_WAIT_SECONDS = 60; // Supabase's default wait between codes to one number
export const MAX_WRONG_TRIES = 5;
export const MAX_TEXTS_PER_HOUR = 5;

export type Purpose = "login" | "signup" | "link";
export type SentText = { to: string; body: string; code: string; purpose: Purpose; at: number };

type Pending = { code: string; purpose: Purpose; expiresAt: number; wrong: number; forUser?: string };

export class PhoneOtpMock {
  readonly outbox: SentText[] = [];
  private pending = new Map<string, Pending>();
  private sends = new Map<string, number[]>();
  /** phone -> user id of the account that signs in with it */
  private accounts = new Map<string, string>();
  private offsetMs = 0;

  constructor(private clock: () => number = Date.now) {}

  now() {
    return this.clock() + this.offsetMs;
  }
  /** Tests: pretend time passed (code expiry, resend wait). */
  advance(seconds: number) {
    this.offsetMs += seconds * 1000;
  }

  accountFor(phone: string): string | undefined {
    return this.accounts.get(phone);
  }
  setAccount(phone: string, userId: string) {
    for (const [p, u] of this.accounts) if (u === userId) this.accounts.delete(p);
    this.accounts.set(phone, userId);
  }

  /** Send a code. login: the number must belong to an account. signup: new account. link: add to `userId`. */
  send(phone: string, purpose: Purpose, userId?: string): { ok: true } | { ok: false; error: PhoneAuthError } {
    const t = this.now();
    const owner = this.accounts.get(phone);
    if (purpose === "login" && !owner) return { ok: false, error: { kind: "no_account" } };
    if (purpose === "link" && owner && owner !== userId) return { ok: false, error: { kind: "phone_taken" } };

    const recent = (this.sends.get(phone) ?? []).filter((at) => t - at < 3600_000);
    const last = recent.at(-1);
    if (last !== undefined && t - last < RESEND_WAIT_SECONDS * 1000) {
      return { ok: false, error: { kind: "wait", seconds: Math.ceil((RESEND_WAIT_SECONDS * 1000 - (t - last)) / 1000) } };
    }
    if (recent.length >= MAX_TEXTS_PER_HOUR) return { ok: false, error: { kind: "too_many_texts" } };

    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    this.pending.set(phone, { code, purpose, expiresAt: t + CODE_TTL_SECONDS * 1000, wrong: 0, forUser: userId });
    this.sends.set(phone, [...recent, t]);
    this.outbox.push({ to: phone, body: `Your Bill Ready code is ${code}`, code, purpose, at: t });
    return { ok: true };
  }

  /** Check a code. On success returns the user id that is now signed in (or that got the number). */
  verify(
    phone: string,
    code: string,
    purpose: Purpose,
    userId?: string,
  ): { ok: true; userId: string; created: boolean } | { ok: false; error: PhoneAuthError } {
    const p = this.pending.get(phone);
    // Signing in and signing up both verify as "sms", like Supabase.
    const sameKind = p && (p.purpose === purpose || (p.purpose !== "link" && purpose !== "link"));
    if (!p || !sameKind) return { ok: false, error: { kind: "bad_code" } };
    if (this.now() > p.expiresAt) {
      this.pending.delete(phone);
      return { ok: false, error: { kind: "bad_code" } };
    }
    if (p.code !== code) {
      p.wrong += 1;
      if (p.wrong >= MAX_WRONG_TRIES) {
        this.pending.delete(phone);
        return { ok: false, error: { kind: "too_many_tries" } };
      }
      return { ok: false, error: { kind: "bad_code" } };
    }
    this.pending.delete(phone); // a code works once
    if (p.purpose === "link") {
      const owner = userId ?? p.forUser!;
      this.setAccount(phone, owner);
      return { ok: true, userId: owner, created: false };
    }
    const existing = this.accounts.get(phone);
    if (existing) return { ok: true, userId: existing, created: false };
    const id = `phone-user-${this.accounts.size + 1}`;
    this.accounts.set(phone, id);
    return { ok: true, userId: id, created: true };
  }
}

declare global {
  var __billreadyPhoneOtp: PhoneOtpMock | undefined;
}

/** The one mock the test-mode app uses (on globalThis so it survives module reloads). */
export function phoneOtpMock(): PhoneOtpMock {
  if (!globalThis.__billreadyPhoneOtp) globalThis.__billreadyPhoneOtp = new PhoneOtpMock();
  return globalThis.__billreadyPhoneOtp;
}

export function resetPhoneOtpMock() {
  globalThis.__billreadyPhoneOtp = undefined;
}
