"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, type Locale } from "@/i18n/config";
import { MESSAGES, type Messages } from "@/i18n/messages";

type I18n = { locale: Locale; setLocale: (l: Locale) => void };

const I18nContext = createContext<I18n | null>(null);

/**
 * Gives client components the current language. Switching (setup's language buttons) updates the
 * screen at once, keeps what's typed on it, remembers the choice in a cookie, and re-renders the
 * server parts of the page in the new language.
 */
export function I18nProvider({ locale: fromServer, children }: { locale: Locale; children: React.ReactNode }) {
  const router = useRouter();
  const [locale, setLocaleState] = useState<Locale>(fromServer);
  // When the server renders a different language (Settings saved, signed in elsewhere), follow it.
  const [seen, setSeen] = useState<Locale>(fromServer);
  if (fromServer !== seen) {
    setSeen(fromServer);
    setLocaleState(fromServer);
  }
  const setLocale = useCallback(
    (l: Locale) => {
      document.cookie = `${LOCALE_COOKIE}=${l}; path=/; max-age=${LOCALE_COOKIE_MAX_AGE}; samesite=lax`;
      document.documentElement.lang = l;
      setLocaleState(l);
      router.refresh();
    },
    [router],
  );
  const value = useMemo(() => ({ locale, setLocale }), [locale, setLocale]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

function useI18n(): I18n {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("I18nProvider is missing");
  return ctx;
}

/** The current language and a way to change it. */
export function useLocale() {
  return useI18n();
}

/** The wording for the current language (client components). */
export function useT(): Messages {
  return MESSAGES[useI18n().locale];
}
