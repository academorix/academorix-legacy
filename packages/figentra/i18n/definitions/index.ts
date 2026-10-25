import { defineLocales } from "../src/core/define-locales";
import { localizeServerText } from "../src/core/server-text";
import type { Catalog, MessageKey } from "../src/core/translator";
import ar from "../locales/ar.json";
import serverAr from "../locales/ar/server.json";
import en from "../locales/en.json";
import serverEn from "../locales/en/server.json";
import ru from "../locales/ru.json";
import serverRu from "../locales/ru/server.json";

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
    // Full day-one language (owner decision 2026-10-25); native review (ACA-480) follows, not a gate.
    ru: { label: "Russian", nativeLabel: "Русский" },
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

export const ACADEMORIX_CATALOGS = { en, ar, ru } as const;

/** Every message key — `t()` in the apps is checked against it. */
export type AcademorixMessageKey = MessageKey<typeof en>;

/** The `server` namespace: English sentences services and shared validators emit, per catalog. */
export const ACADEMORIX_SERVER_TEXT: Readonly<Record<string, Catalog>> = {
  en: serverEn,
  ar: serverAr,
  ru: serverRu,
};

/**
 * English server text (API errors, validator sentences, server-built labels) → the language of
 * `catalog` (`ACADEMORIX_LOCALES.get(locale).catalog`); English and unknown sentences pass through.
 */
export function serverTextFor(catalog: string): (text: string) => string {
  const target = catalog === "en" ? null : ACADEMORIX_SERVER_TEXT[catalog];
  return target ? (text) => localizeServerText(text, serverEn, target) : (text) => text;
}
