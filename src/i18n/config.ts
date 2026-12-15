/** The languages a contractor can pick for the app. Customer-facing pages (invoice email, pay page, PDF) stay English. */
export const LOCALES = ["en", "es"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";

/** Remembers the language in this browser, so pages render in it before (and without) a database read. */
export const LOCALE_COOKIE = "br_locale";
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** Each language's name, written in that language, so a contractor can find their own. */
export const LOCALE_NAMES: Record<Locale, string> = { en: "English", es: "Español" };

export function isLocale(v: unknown): v is Locale {
  return v === "en" || v === "es";
}

export function toLocale(v: unknown): Locale {
  return isLocale(v) ? v : DEFAULT_LOCALE;
}

/** The Intl locale used to format numbers and dates for each language (US Spanish for "es"). */
export const INTL_LOCALE: Record<Locale, string> = { en: "en-US", es: "es-US" };
