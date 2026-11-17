// Academorix file contract:
// Purpose: The supported languages of the help centre and their direction.
// Boundary: what i18n.function declares and nothing the rest of the site module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { defineI18n } from "fumadocs-core/i18n";

/**
 * Help centre languages, the product's three (apps/web/lib/i18n/locale.ts): English under /en,
 * Arabic under /ar (right to left), Russian under /ru; every URL carries its language
 * (next.config.mjs explains why English is prefixed here). An article without an `.ar.mdx` /
 * `.ru.mdx` file shows the English one (`fallbackLanguage`), marked as untranslated and kept
 * out of the sitemap; TRANSLATIONS.md lists what waits for a native translation.
 */
export const i18n = defineI18n({
  defaultLanguage: "en",
  languages: ["en", "ar", "ru"],
  hideLocale: "never",
  parser: "dot",
  fallbackLanguage: "en",
});

export type Lang = (typeof i18n.languages)[number];

export const LANGS = i18n.languages as readonly Lang[];

export const LANG_META: Record<Lang, { dir: "ltr" | "rtl"; label: string; ogLocale: string }> = {
  en: { dir: "ltr", label: "English", ogLocale: "en_AE" },
  ar: { dir: "rtl", label: "العربية", ogLocale: "ar_AE" },
  ru: { dir: "ltr", label: "Русский", ogLocale: "ru_RU" },
};

export function isLang(value: string | undefined): value is Lang {
  return (LANGS as readonly string[]).includes(value ?? "");
}

/** A help path in `lang`: `/x` → `/en/x`, `/ar/x`; `/` → `/en`. */
export function langPath(path: string, lang: Lang): string {
  return path === "/" ? `/${lang}` : `/${lang}${path}`;
}

/**
 * An article's link in the reader's language. Articles link to each other without a language
 * (`/getting-started/roles`); other hrefs (external, anchors, already prefixed) pass through.
 */
export function localiseHref(href: string | undefined, lang: Lang): string | undefined {
  if (!href || !href.startsWith("/") || href.startsWith("//")) return href;
  if (/^\/(en|ar|ru)(\/|$|#)/.test(href) || href.startsWith("/api/")) return href;
  const [path, hash] = href.split("#");
  return `${langPath(path || "/", lang)}${hash ? `#${hash}` : ""}`;
}
