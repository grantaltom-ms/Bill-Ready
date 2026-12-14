import { describe, expect, it } from "vitest";
import { friendlyAuthError, loginErrorMessage } from "@/lib/auth-messages";
import { MESSAGES } from "@/i18n/messages";

describe("auth messages", () => {
  it("explains Supabase rate limits in plain words", () => {
    expect(friendlyAuthError("email rate limit exceeded")).toMatch(/Too many sign-in emails/);
    expect(friendlyAuthError("For security purposes, you can only request this after 24 seconds.")).toMatch(/Too many/);
  });
  it("passes other errors through", () => {
    expect(friendlyAuthError("Signups not allowed")).toBe("Signups not allowed");
  });
  it("explains a failed link click", () => {
    expect(loginErrorMessage("link")).toMatch(/same device/);
    expect(loginErrorMessage(undefined)).toBeNull();
  });
  it("speaks Spanish when given the Spanish wording", () => {
    const es = MESSAGES.es;
    expect(friendlyAuthError("email rate limit exceeded", es)).toBe(es.auth.errors.rateLimit);
    expect(friendlyAuthError("Invalid email address", es)).toBe(es.auth.errors.badEmail);
    expect(friendlyAuthError("Signups not allowed", es)).toBe("Signups not allowed");
    expect(loginErrorMessage("link", es)).toBe(es.auth.errors.linkFailed);
    expect(loginErrorMessage("other", es)).toBe(es.auth.errors.signInFailed);
  });
});
