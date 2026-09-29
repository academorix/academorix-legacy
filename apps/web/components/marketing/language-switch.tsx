"use client";

import { usePathname } from "next/navigation";

import { LOCALES, LOCALE_META, localeOfPath, switchLocalePath } from "@/lib/i18n/locale";

import { useSiteCopy } from "../site/site-copy";
import { PreferencePicker, type PickerOption } from "./preferences/picker";

/** English is spoken across many countries: a globe. Arabic: the Arabic-language flag (ض). */
const LANGUAGE_FLAG = { en: "globe", ar: "arabic" } as const;

const OPTIONS: PickerOption[] = LOCALES.map((l) => ({
  id: l,
  flag: LANGUAGE_FLAG[l],
  label: LOCALE_META[l].label,
  lang: LOCALE_META[l].htmlLang,
  textValue: LOCALE_META[l].label,
}));

/**
 * Language picker (footer and mobile menu). Rows show each language in its own script.
 * Choosing one loads this page in that language (`switchLocalePath`), keeping the query and
 * hash. A full document load by design: EN and AR are separate root layouts (`lang`/`dir`).
 */
export function LanguageSwitch({
  className,
  popoverClassName,
}: {
  className?: string;
  popoverClassName?: string;
}) {
  const pathname = usePathname() ?? "/";
  const locale = localeOfPath(pathname);
  const { preferences } = useSiteCopy().settings;
  return (
    <PreferencePicker
      className={className}
      popoverClassName={popoverClassName}
      label={preferences.languageLabel}
      options={OPTIONS}
      selected={locale}
      onSelect={(to) => {
        const target = LOCALES.find((l) => l === to);
        if (!target) return;
        const { search, hash } = window.location;
        window.location.assign(`${switchLocalePath(pathname, target)}${search}${hash}`);
      }}
    />
  );
}
