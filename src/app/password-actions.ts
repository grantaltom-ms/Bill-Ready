"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getStore } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { requestOrigin } from "@/lib/origin";
import { setLocaleCookie } from "@/i18n/server";
import {
  sendPasswordReset,
  setPassword,
  signInWithPassword,
  signUpWithPassword,
  type PasswordError,
} from "@/lib/password-auth";

/** Where to go after signing in: only a path on this site. */
function safeNext(raw: FormDataEntryValue | null): string {
  const next = typeof raw === "string" ? raw : "";
  return next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
}

const emailOf = (form: FormData) => z.string().trim().email().max(200).safeParse(String(form.get("email") ?? ""));

// ---------- login page

export type PasswordLoginState = {
  mode: "signin" | "signup";
  email?: string;
  error?: PasswordError;
  notice?: "check_email" | "reset_sent";
  /** Changes on every answer, so the form redraws with the email kept and the password cleared. */
  n: number;
};

export async function passwordLoginAction(prev: PasswordLoginState | null, form: FormData): Promise<PasswordLoginState> {
  const intent = String(form.get("intent") ?? "signin");
  const n = (prev?.n ?? 0) + 1;
  const typed = String(form.get("email") ?? "").trim();

  if (intent === "to_signup") return { mode: "signup", email: typed, n };
  if (intent === "to_signin") return { mode: "signin", email: typed, n };

  const mode = intent === "signup" ? "signup" : "signin";
  const email = emailOf(form);
  if (!email.success) return { mode, email: typed, error: "invalid_email", n };
  const password = String(form.get("password") ?? "");

  if (intent === "forgot") {
    const sent = await sendPasswordReset(email.data, await resetCallback());
    return sent.ok
      ? { mode: "signin", email: email.data, notice: "reset_sent", n }
      : { mode: "signin", email: email.data, error: sent.error, n };
  }

  if (intent === "signup") {
    const made = await signUpWithPassword(email.data, password, `${await requestOrigin()}/auth/callback`);
    if (!made.ok) return { mode: "signup", email: email.data, error: made.error, n };
    if (made.signedIn) {
      revalidatePath("/", "layout");
      redirect("/onboarding");
    }
    return { mode: "signin", email: email.data, notice: "check_email", n };
  }

  if (!password) return { mode: "signin", email: email.data, error: "wrong", n };
  const ok = await signInWithPassword(email.data, password);
  if (!ok.ok) return { mode: "signin", email: email.data, error: ok.error, n };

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

/** The reset link signs them in, then opens Settings with the new-password box ready. */
async function resetCallback() {
  return `${await requestOrigin()}/auth/callback?next=${encodeURIComponent("/settings?password=new")}`;
}

// ---------- Settings

export type SetPasswordState = { ok: true } | { ok: false; error: PasswordError } | null;

export async function setPasswordAction(_prev: SetPasswordState, form: FormData): Promise<SetPasswordState> {
  const user = await requireUser();
  const result = await setPassword(user.email, String(form.get("password") ?? ""));
  if (!result.ok) return result;
  revalidatePath("/settings");
  return { ok: true };
}
