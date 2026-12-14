"use client";

import { useState } from "react";
import { LOCALES, LOCALE_NAMES, type Locale } from "@/i18n/config";
import { useLocale, useT } from "@/i18n/client";

/**
 * Two big buttons, English / Español. Tapping one switches the screen right away (anything
 * typed on the page stays) and remembers the choice in this browser. With `save`, the choice is
 * also stored on the contractor's account first (Settings).
 */
export function LanguageChoice({ save }: { save?: (l: Locale) => Promise<unknown> }) {
  const t = useT();
  const { locale, setLocale } = useLocale();
  const [busy, setBusy] = useState(false);

  async function pick(l: Locale) {
    if (l === locale || busy) return;
    if (save) {
      setBusy(true);
      try {
        await save(l);
      } finally {
        setBusy(false);
      }
    }
    setLocale(l);
  }

  return (
    <fieldset data-testid="language-choice" disabled={busy}>
      <legend className="sr-only">{t.common.language.choose}</legend>
      <div className="grid grid-cols-2 gap-2">
        {LOCALES.map((l) => (
          <button
            key={l}
            type="button"
            lang={l}
            aria-pressed={locale === l}
            onClick={() => pick(l)}
            className={`rounded border px-3 py-3 text-center font-medium ${
              locale === l ? "border-evergreen bg-accent-soft text-evergreen" : "border-line text-muted"
            }`}
          >
            {LOCALE_NAMES[l]}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
