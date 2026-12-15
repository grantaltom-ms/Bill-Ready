import { describe, expect, it } from "vitest";
import { checkNewPassword, passwordErrorFrom } from "@/lib/password-auth/rules";
import { MESSAGES } from "@/i18n/messages";

describe("new password rules", () => {
  it("needs at least 8 characters", () => {
    expect(checkNewPassword("short1!")).toBe("too_short");
    expect(checkNewPassword("12345678")).toBeNull();
  });
  it("refuses passwords past 72 bytes (Supabase would quietly ignore the rest)", () => {
    expect(checkNewPassword("a".repeat(72))).toBeNull();
    expect(checkNewPassword("a".repeat(73))).toBe("too_long");
    // Accented letters take 2 bytes each.
    expect(checkNewPassword("ñ".repeat(37))).toBe("too_long");
  });
});

describe("Supabase password errors", () => {
  it.each([
    [{ code: "invalid_credentials", message: "Invalid login credentials" }, "wrong"],
    [{ message: "Invalid login credentials" }, "wrong"],
    [{ code: "email_not_confirmed", message: "Email not confirmed" }, "not_confirmed"],
    [{ code: "same_password", message: "New password should be different from the old password." }, "same_password"],
    [{ code: "weak_password", message: "Password should be at least 6 characters." }, "weak"],
    [{ code: "reauthentication_needed", message: "Password update requires reauthentication." }, "needs_recent_sign_in"],
    [{ code: "over_request_rate_limit", message: "Request rate limit reached" }, "rate_limit"],
    [{ message: "For security purposes, you can only request this after 42 seconds." }, "rate_limit"],
    [{ status: 429, message: "Too many requests" }, "rate_limit"],
    [{ code: "email_address_invalid", message: "Email address is invalid" }, "invalid_email"],
    [{ message: "Database error saving new user" }, "failed"],
  ] as const)("%o → %s", (error, kind) => {
    expect(passwordErrorFrom(error)).toBe(kind);
  });

  it("has words for every error kind in English and Spanish", () => {
    const kinds = ["invalid_email", "too_short", "too_long", "wrong", "not_confirmed", "same_password", "weak", "needs_recent_sign_in", "rate_limit", "failed"] as const;
    for (const locale of ["en", "es"] as const) {
      for (const k of kinds) expect(MESSAGES[locale].auth.password.errors[k]).toBeTruthy();
    }
  });
});
