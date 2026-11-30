"use client";

import { displayNameOf } from "@academorix/i18n";
import { LanguageSwitcher, type LanguageSwitcherWords } from "@academorix/i18n/web";
import { usePathname } from "next/navigation";

import {
  LOCALES,
  LOCALE_META,
  isLocale,
  localeOfPath,
  switchLocalePath,
} from "@/src/functions/i18n/locale.function";

import { useSiteCopy } from "@/src/components/site/site-copy";

/**
 * The site's fifteen languages for the shared switcher: the URL prefix is the code, the language's
 * own name is the native label, and the English name (searched, never drawn) comes from the
 * platform. No flags, and no "Beta" on a language (apps/academorix/docs/src/internal/standards/ui.md "Language switcher").
 */
const SITE_LANGUAGES = LOCALES.map((code) => ({
  code,
  label: displayNameOf(LOCALE_META[code].htmlLang, "en") ?? LOCALE_META[code].label,
  nativeLabel: LOCALE_META[code].label,
  dir: LOCALE_META[code].dir,
}));

/**
 * THE language switcher of the landing: `LanguageSwitcher` of `@academorix/i18n/web`, the one every
 * web app uses (search first, Suggested then All languages, the current row with the check and the
 * slanted bar). The header draws it as the quiet bordered control, the footer as its link-style
 * trigger, the phone menu as the bordered control beside the currency. Choosing a language loads
 * this page in it (`switchLocalePath`) and keeps the query and the #section: a full document load
 * by design, each locale is its own root layout with its own `lang` and `dir`. Below the md
 * breakpoint every trigger opens the list as a full-height bottom sheet (search fixed at the top,
 * 44 px rows), like the currency picker; at md and up it stays the popover (ACA-2358).
 */
export function LanguageSwitch({
  variant = "footer",
  className,
}: {
  variant?: "header" | "footer" | "row";
  className?: string;
}) {
  const pathname = usePathname() ?? "/";
  const locale = localeOfPath(pathname);
  const { preferences, land } = useSiteCopy().settings;
  const words: LanguageSwitcherWords = {
    label: preferences.languageLabel,
    triggerLabel: (name) => preferences.languageCurrent.replace("{language}", name),
    search: preferences.languageSearch,
    noMatches: preferences.languageNoMatches,
    suggested: preferences.languageSuggested,
    allLanguages: preferences.languageAll,
    selected: preferences.languageSelected,
    // The phone sheet's close button (below md the list opens as a bottom sheet, ACA-2358).
    close: land.pbar.close,
  };
  return (
    <LanguageSwitcher
      className={className}
      locales={SITE_LANGUAGES}
      value={locale}
      variant={variant}
      words={words}
      onChange={(to) => {
        if (!isLocale(to)) return;
        const { search, hash } = window.location;
        window.location.assign(`${switchLocalePath(pathname, to)}${search}${hash}`);
      }}
    />
  );
}
