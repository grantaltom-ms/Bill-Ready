"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getStore, isTestMode } from "@/lib/db";
import { updateMemoryUser } from "@/lib/db/memory";
import { requireUser } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { requestOrigin } from "@/lib/origin";
import { setLocaleCookie } from "@/i18n/server";
import { sendPhoneCode, verifyPhoneCode, type PhoneAuthError } from "@/lib/phone-auth";
import { cleanCode, normalizeUsPhone } from "@/lib/phone-auth/phone";
import { RESEND_WAIT_SECONDS } from "@/lib/phone-auth/mock";

/**
 * Sign-in by texted code, and adding a number (or a backup email) in Settings.
 * The screens get back a step and an error *kind*; they word it in the contractor's language.
 */

type Intent = "send" | "create" | "resend" | "verify" | "restart" | "cancel";

const intentOf = (form: FormData) => String(form.get("intent") ?? "") as Intent;

/** Where to go after signing in: only a path on this site. */
function safeNext(raw: FormDataEntryValue | null): string {
  const next = typeof raw === "string" ? raw : "";
  return next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
}

/** The step after a code went out: when the "new code" button turns on again. */
function codeSent(seconds = RESEND_WAIT_SECONDS) {
  return { sentAt: Date.now(), resendIn: seconds };
}

// ---------- sign in (login page)

export type PhoneLoginState =
  | { step: "phone"; error?: PhoneAuthError }
  | { step: "no_account"; phone: string; error?: PhoneAuthError }
  | {
      step: "code";
      phone: string;
      purpose: "login" | "signup";
      sentAt: number;
      resendIn: number;
      resent?: boolean;
      error?: PhoneAuthError;
    };

export async function phoneLoginAction(prev: PhoneLoginState | null, form: FormData): Promise<PhoneLoginState> {
  const intent = intentOf(form);
  if (intent === "restart") return { step: "phone" };

  if (intent === "send") {
    const phone = normalizeUsPhone(String(form.get("phone") ?? ""));
    if (!phone) return { step: "phone", error: { kind: "invalid_phone" } };
    const sent = await sendPhoneCode(phone, "login");
    if (sent.ok) return { step: "code", phone, purpose: "login", ...codeSent() };
    if (sent.error.kind === "no_account") return { step: "no_account", phone };
    // A code went out a moment ago (back button, double tap): let them type that one.
    if (sent.error.kind === "wait") {
      return { step: "code", phone, purpose: "login", ...codeSent(sent.error.seconds), error: sent.error };
    }
    return { step: "phone", error: sent.error };
  }

  // Every other step carries the number it's about (hidden field), never trusting anything else.
  const phone = normalizeUsPhone(String(form.get("phone") ?? ""));
  if (!phone) return { step: "phone", error: { kind: "invalid_phone" } };

  if (intent === "create") {
    const sent = await sendPhoneCode(phone, "signup");
    if (sent.ok) return { step: "code", phone, purpose: "signup", ...codeSent() };
    if (sent.error.kind === "wait") {
      return { step: "code", phone, purpose: "signup", ...codeSent(sent.error.seconds), error: sent.error };
    }
    return { step: "no_account", phone, error: sent.error };
  }

  const purpose = form.get("purpose") === "signup" ? "signup" : "login";
  const keep = prev?.step === "code" && prev.phone === phone ? { sentAt: prev.sentAt, resendIn: 0 } : { sentAt: 0, resendIn: 0 };

  if (intent === "resend") {
    const sent = await sendPhoneCode(phone, purpose);
    if (sent.ok) return { step: "code", phone, purpose, ...codeSent(), resent: true };
    if (sent.error.kind === "wait") {
      return { step: "code", phone, purpose, ...codeSent(sent.error.seconds), error: sent.error };
    }
    if (sent.error.kind === "no_account") return { step: "no_account", phone };
    return { step: "code", phone, purpose, ...keep, error: sent.error };
  }

  if (intent === "verify") {
    const code = cleanCode(String(form.get("code") ?? ""));
    if (!code) return { step: "code", phone, purpose, ...keep, error: { kind: "invalid_code" } };
    const ok = await verifyPhoneCode(phone, code, purpose);
    if (!ok.ok) return { step: "code", phone, purpose, ...keep, error: ok.error };

    // Open the app in the language saved on this account (as the email link does).
    try {
      const store = getStore();
      const user = await store.currentUser();
      const contractor = user ? await store.contractorForUser(user.id) : null;
      if (contractor) await setLocaleCookie(contractor.locale);
    } catch {
      // Not worth failing sign-in over; the browser keeps whatever language it had.
    }
    revalidatePath("/", "layout");
    redirect(safeNext(form.get("next")));
  }

  return { step: "phone" };
}

// ---------- add or change the sign-in number (Settings)

export type LinkPhoneState =
  | { step: "idle"; saved?: boolean; error?: PhoneAuthError }
  | { step: "code"; phone: string; sentAt: number; resendIn: number; resent?: boolean; error?: PhoneAuthError };

export async function linkPhoneAction(prev: LinkPhoneState | null, form: FormData): Promise<LinkPhoneState> {
  const user = await requireUser();
  const intent = intentOf(form);
  if (intent === "cancel") return { step: "idle" };

  const phone = normalizeUsPhone(String(form.get("phone") ?? ""));
  if (!phone) {
    return prev?.step === "code" && intent !== "send"
      ? { ...prev, error: { kind: "invalid_phone" } }
      : { step: "idle", error: { kind: "invalid_phone" } };
  }

  if (intent === "send" || intent === "resend") {
    if (user.phone === phone) return { step: "idle", saved: true };
    const sent = await sendPhoneCode(phone, "link", user.id);
    if (sent.ok) return { step: "code", phone, ...codeSent(), resent: intent === "resend" };
    if (sent.error.kind === "wait") return { step: "code", phone, ...codeSent(sent.error.seconds), error: sent.error };
    if (intent === "resend" && prev?.step === "code") return { ...prev, resendIn: 0, error: sent.error };
    return { step: "idle", error: sent.error };
  }

  if (intent === "verify") {
    const keep = prev?.step === "code" ? { sentAt: prev.sentAt } : { sentAt: 0 };
    const code = cleanCode(String(form.get("code") ?? ""));
    if (!code) return { step: "code", phone, ...keep, resendIn: 0, error: { kind: "invalid_code" } };
    const ok = await verifyPhoneCode(phone, code, "link", user.id);
    if (!ok.ok) return { step: "code", phone, ...keep, resendIn: 0, error: ok.error };
    if (isTestMode) updateMemoryUser({ phone });
    revalidatePath("/settings");
    return { step: "idle", saved: true };
  }

  return { step: "idle" };
}

// ---------- add a backup email (accounts that started with a phone number)

export type AddEmailState = { ok: true } | { ok: false; error: "invalid" | "taken" | "failed" } | null;

export async function addEmailAction(_prev: AddEmailState, form: FormData): Promise<AddEmailState> {
  await requireUser();
  const email = z.string().trim().email().max(200).safeParse(String(form.get("email") ?? ""));
  if (!email.success) return { ok: false, error: "invalid" };
  if (isTestMode) {
    // No email goes out in test mode; act as if the link was already tapped.
    updateMemoryUser({ email: email.data });
    revalidatePath("/settings");
    return { ok: true };
  }
  const sb = await supabaseServer();
  const { error } = await sb.auth.updateUser(
    { email: email.data },
    { emailRedirectTo: `${await requestOrigin()}/auth/callback?next=/settings` },
  );
  if (error) {
    console.error("[auth] add email failed:", error.code ?? "", error.message);
    const taken = error.code === "email_exists" || /already/i.test(error.message);
    return { ok: false, error: taken ? "taken" : "failed" };
  }
  return { ok: true };
}
