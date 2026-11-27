import { defineLocales } from "../src/core/define-locales";
import type { MessageKey } from "../src/core/translator";
import ar from "../locales/ar.json";
import bn from "../locales/bn.json";
import de from "../locales/de.json";
import en from "../locales/en.json";
import es from "../locales/es.json";
import fa from "../locales/fa.json";
import fil from "../locales/fil.json";
import fr from "../locales/fr.json";
import hi from "../locales/hi.json";
import ml from "../locales/ml.json";
import ptBR from "../locales/pt-BR.json";
import ru from "../locales/ru.json";
import tr from "../locales/tr.json";
import ur from "../locales/ur.json";
import zhHans from "../locales/zh-Hans.json";

/*
 * Academorix's locale list and catalogs — the *definitions* the core's factories take.
 * English is the source catalog; `locales/ar.json` is the reviewable Arabic and the other thirteen are the languages of
 * LANGUAGES-15.md (plural forms per CLDR, see `core/plural-rules.ts`). A language that lacks a key shows the English
 * text for that key, never an empty string. `en-XA` / `ar-XB`
 * are QA pseudo-locales (accented + padded English; English laid out right-to-left), hidden
 * from production pickers. Western digits everywhere by default; Arabic-Indic is a per-person
 * setting (pending the owner's confirmation).
 */
export const ACADEMORIX_LOCALES = defineLocales(
  {
    en: { label: "English", nativeLabel: "English" },
    ar: { label: "Arabic", nativeLabel: "العربية" },
    // The "Beta" mark is gone from every language (owner, 2026-11-19); `beta` stays in the core for a future language.
    hi: { label: "Hindi", nativeLabel: "हिन्दी" },
    ur: { label: "Urdu", nativeLabel: "اردو" },
    bn: { label: "Bengali", nativeLabel: "বাংলা" },
    ml: { label: "Malayalam", nativeLabel: "മലയാളം" },
    fil: { label: "Filipino", nativeLabel: "Filipino" },
    fa: { label: "Persian", nativeLabel: "فارسی" },
    ru: { label: "Russian", nativeLabel: "Русский" },
    "zh-Hans": { label: "Chinese (Simplified)", nativeLabel: "简体中文" },
    fr: { label: "French", nativeLabel: "Français" },
    es: { label: "Spanish", nativeLabel: "Español" },
    "pt-BR": { label: "Portuguese (Brazil)", nativeLabel: "Português" },
    de: { label: "German", nativeLabel: "Deutsch" },
    tr: { label: "Turkish", nativeLabel: "Türkçe" },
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
  readonly hi: typeof hi;
  readonly ur: typeof ur;
  readonly bn: typeof bn;
  readonly ml: typeof ml;
  readonly fil: typeof fil;
  readonly fa: typeof fa;
  readonly ru: typeof ru;
  readonly "zh-Hans": typeof zhHans;
  readonly fr: typeof fr;
  readonly es: typeof es;
  readonly "pt-BR": typeof ptBR;
  readonly de: typeof de;
  readonly tr: typeof tr;
} = { en, ar, hi, ur, bn, ml, fil, fa, ru, "zh-Hans": zhHans, fr, es, "pt-BR": ptBR, de, tr };

/** Every message key — `t()` in the apps is checked against it. */
export type AcademorixMessageKey = MessageKey<typeof en>;
