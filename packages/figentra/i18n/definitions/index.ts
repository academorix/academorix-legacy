import { defineLocales } from "../src/core/define-locales";
import type { MessageKey } from "../src/core/translator";
import ar from "../locales/ar.json";
import en from "../locales/en.json";
import ru from "../locales/ru.json";

/*
 * Academorix's locale list and catalogs — the *definitions* the core's factories take.
 * English is the source catalog; `locales/ar.json` is the reviewable Arabic and `locales/ru.json` the Russian (plural forms one / few / many / other). `en-XA` / `ar-XB`
 * are QA pseudo-locales (accented + padded English; English laid out right-to-left), hidden
 * from production pickers. Western digits everywhere by default; Arabic-Indic is a per-person
 * setting (pending the owner's confirmation).
 */
export const ACADEMORIX_LOCALES = defineLocales(
  {
    en: { label: "English", nativeLabel: "English" },
    ar: { label: "Arabic", nativeLabel: "العربية" },
    // Beta until native review (owner decision 2026-10-18 §8.14, row 18.17).
    ru: { label: "Russian", nativeLabel: "Русский", beta: true },
    "en-XA": {
      label: "Pseudo (accented)",
      nativeLabel: "[Þšéûðö]",
      catalog: "en",
      pseudo: "accent",
      qa: true,
    },
    "ar-XB": {
      label: "Pseudo (RTL)",
      nativeLabel: "Pseudo RTL",
      catalog: "en",
      pseudo: "bidi",
      qa: true,
    },
  },
  { defaultLocale: "en" },
);

export type AcademorixLocale = (typeof ACADEMORIX_LOCALES.codes)[number];

// Annotated: the inferred literal type of three full catalogs is too large for a declaration file
// (TS7056 in the tsdown dts build); `typeof en` keeps the same type without spelling it out.
export const ACADEMORIX_CATALOGS: {
  readonly en: typeof en;
  readonly ar: typeof ar;
  readonly ru: typeof ru;
} = { en, ar, ru };

/** Every message key — `t()` in the apps is checked against it. */
export type AcademorixMessageKey = MessageKey<typeof en>;
