import { cookies } from "next/headers";
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, toLocale, type Locale } from "@/i18n/config";
import { MESSAGES, type Messages } from "@/i18n/messages";

/**
 * The language for this request. The browser cookie is what pages render from; the contractor's
 * saved choice (br_contractors.locale) is copied into it at setup, in Settings and at sign-in.
 */
export async function getLocale(): Promise<Locale> {
  const jar = await cookies();
  return toLocale(jar.get(LOCALE_COOKIE)?.value);
}

/** The wording for this request's language (server components and server actions). */
export async function getT(): Promise<Messages> {
  return MESSAGES[await getLocale()];
}

/** Remember the language in this browser. Only from a server action or route handler. */
export async function setLocaleCookie(locale: Locale) {
  const jar = await cookies();
  jar.set(LOCALE_COOKIE, locale, { path: "/", maxAge: LOCALE_COOKIE_MAX_AGE, sameSite: "lax" });
}
