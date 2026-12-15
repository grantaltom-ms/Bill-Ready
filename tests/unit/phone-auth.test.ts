import { describe, expect, it } from "vitest";
import { cleanCode, formatUsPhone, fromSupabasePhone, maskUsPhone, normalizeUsPhone } from "@/lib/phone-auth/phone";
import { phoneAuthErrorFrom } from "@/lib/phone-auth/errors";
import { CODE_TTL_SECONDS, MAX_TEXTS_PER_HOUR, MAX_WRONG_TRIES, PhoneOtpMock, RESEND_WAIT_SECONDS } from "@/lib/phone-auth/mock";
import { phoneErrorText } from "@/lib/phone-auth/messages";
import { MESSAGES } from "@/i18n/messages";

const NUM = "+12065550123";

describe("phone numbers", () => {
  it("accepts the ways people type a US number", () => {
    for (const typed of ["(206) 555-0123", "206.555.0123", "206-555-0123", "2065550123", "+1 206 555 0123", "1-206-555-0123"]) {
      expect(normalizeUsPhone(typed)).toBe(NUM);
    }
  });
  it("rejects things that aren't a US number", () => {
    for (const typed of ["", "555-0123", "you@company.com", "206555012", "20655501234", "(106) 555-0123", "(206) 155-0123", "call me"]) {
      expect(normalizeUsPhone(typed)).toBeNull();
    }
  });
  it("reads Supabase's stored form and shows numbers back", () => {
    expect(fromSupabasePhone("12065550123")).toBe(NUM);
    expect(fromSupabasePhone("")).toBeNull();
    expect(formatUsPhone(NUM)).toBe("(206) 555-0123");
    expect(maskUsPhone(NUM)).toBe("(•••) •••-0123");
  });
  it("cleans a pasted code", () => {
    expect(cleanCode(" 123 456 ")).toBe("123456");
    expect(cleanCode("123-456")).toBe("123456");
    expect(cleanCode("12345")).toBeNull();
    expect(cleanCode("12345a")).toBeNull();
  });
});

describe("Supabase errors in plain words", () => {
  it("maps each code we expect", () => {
    expect(phoneAuthErrorFrom({ code: "otp_disabled", message: "Signups not allowed for otp" })).toEqual({ kind: "no_account" });
    expect(phoneAuthErrorFrom({ message: "For security purposes, you can only request this after 42 seconds." })).toEqual({ kind: "wait", seconds: 42 });
    expect(phoneAuthErrorFrom({ code: "otp_expired", message: "Token has expired or is invalid" })).toEqual({ kind: "bad_code" });
    expect(phoneAuthErrorFrom({ code: "over_sms_send_rate_limit", message: "x" })).toEqual({ kind: "too_many_texts" });
    expect(phoneAuthErrorFrom({ code: "phone_exists", message: "x" })).toEqual({ kind: "phone_taken" });
    expect(phoneAuthErrorFrom({ code: "phone_provider_disabled", message: "x" })).toEqual({ kind: "not_ready" });
    expect(phoneAuthErrorFrom({ message: "Unsupported phone provider" })).toEqual({ kind: "not_ready" });
    expect(phoneAuthErrorFrom({ message: "something odd" })).toEqual({ kind: "failed" });
  });
  it("has wording for every kind, in both languages", () => {
    const kinds = ["invalid_phone", "invalid_code", "no_account", "too_many_texts", "bad_code", "too_many_tries", "phone_taken", "not_ready", "failed"] as const;
    for (const t of [MESSAGES.en, MESSAGES.es]) {
      for (const kind of kinds) expect(phoneErrorText(t, { kind }).length).toBeGreaterThan(10);
      expect(phoneErrorText(t, { kind: "wait", seconds: 30 })).toContain("30");
    }
  });
});

describe("pretend texting service", () => {
  function setup() {
    let now = 1_000_000;
    const mock = new PhoneOtpMock(() => now);
    const tick = (s: number) => (now += s * 1000);
    const lastCode = () => mock.outbox.at(-1)!.code;
    return { mock, tick, lastCode };
  }

  it("won't sign in a number no account uses, but can create one", () => {
    const { mock, lastCode } = setup();
    expect(mock.send(NUM, "login")).toEqual({ ok: false, error: { kind: "no_account" } });
    expect(mock.outbox).toHaveLength(0);
    expect(mock.send(NUM, "signup")).toEqual({ ok: true });
    const made = mock.verify(NUM, lastCode(), "signup");
    expect(made).toMatchObject({ ok: true, created: true });
    expect(mock.accountFor(NUM)).toBeDefined();
  });

  it("adds a number to an existing account, then signs in with it many times", () => {
    const { mock, tick, lastCode } = setup();
    expect(mock.send(NUM, "link", "user-1")).toEqual({ ok: true });
    expect(mock.verify(NUM, lastCode(), "link", "user-1")).toMatchObject({ ok: true, userId: "user-1" });
    for (let i = 0; i < 3; i++) {
      tick(RESEND_WAIT_SECONDS + 1);
      expect(mock.send(NUM, "login")).toEqual({ ok: true });
      expect(mock.verify(NUM, lastCode(), "login")).toMatchObject({ ok: true, userId: "user-1", created: false });
    }
  });

  it("each code works once, and a new code replaces the old one", () => {
    const { mock, tick, lastCode } = setup();
    mock.setAccount(NUM, "user-1");
    mock.send(NUM, "login");
    const first = lastCode();
    tick(RESEND_WAIT_SECONDS);
    mock.send(NUM, "login");
    const second = lastCode();
    if (first !== second) expect(mock.verify(NUM, first, "login")).toMatchObject({ ok: false, error: { kind: "bad_code" } });
    expect(mock.verify(NUM, second, "login")).toMatchObject({ ok: true });
    expect(mock.verify(NUM, second, "login")).toMatchObject({ ok: false, error: { kind: "bad_code" } });
  });

  it("codes stop working after 10 minutes", () => {
    const { mock, tick, lastCode } = setup();
    mock.setAccount(NUM, "user-1");
    mock.send(NUM, "login");
    tick(CODE_TTL_SECONDS + 1);
    expect(mock.verify(NUM, lastCode(), "login")).toMatchObject({ ok: false, error: { kind: "bad_code" } });
  });

  it("locks the code after too many wrong tries", () => {
    const { mock, lastCode } = setup();
    mock.setAccount(NUM, "user-1");
    mock.send(NUM, "login");
    const right = lastCode();
    const wrong = right === "000000" ? "111111" : "000000";
    for (let i = 1; i < MAX_WRONG_TRIES; i++) expect(mock.verify(NUM, wrong, "login")).toMatchObject({ error: { kind: "bad_code" } });
    expect(mock.verify(NUM, wrong, "login")).toMatchObject({ error: { kind: "too_many_tries" } });
    expect(mock.verify(NUM, right, "login")).toMatchObject({ error: { kind: "bad_code" } });
  });

  it("makes people wait between codes and caps codes per hour", () => {
    const { mock, tick } = setup();
    mock.setAccount(NUM, "user-1");
    expect(mock.send(NUM, "login")).toEqual({ ok: true });
    const again = mock.send(NUM, "login");
    expect(again).toMatchObject({ ok: false, error: { kind: "wait" } });
    for (let i = 1; i < MAX_TEXTS_PER_HOUR; i++) {
      tick(RESEND_WAIT_SECONDS);
      expect(mock.send(NUM, "login")).toEqual({ ok: true });
    }
    tick(RESEND_WAIT_SECONDS);
    expect(mock.send(NUM, "login")).toEqual({ ok: false, error: { kind: "too_many_texts" } });
    tick(3600);
    expect(mock.send(NUM, "login")).toEqual({ ok: true });
  });

  it("won't put one number on two accounts", () => {
    const { mock } = setup();
    mock.setAccount(NUM, "user-1");
    expect(mock.send(NUM, "link", "user-2")).toEqual({ ok: false, error: { kind: "phone_taken" } });
  });
});
