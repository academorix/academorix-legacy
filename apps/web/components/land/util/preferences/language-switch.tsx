"use client";

import { usePathname } from "next/navigation";

import { LOCALES, LOCALE_META, localeOfPath, switchLocalePath } from "@/lib/i18n/locale";

import { Status } from "@/components/land/kit/base";
import { useSiteCopy } from "@/components/site/site-copy";
import { PreferencePicker, type PickerOption } from "./picker";

/**
 * Language picker (footer). Rows show each language in its own script, never a flag or an icon.
 * Choosing one loads this page in that language (`switchLocalePath`), keeping the query and
 * hash. A full document load by design: each locale is a separate root layout (`lang`/`dir`).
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
  const { preferences, land } = useSiteCopy().settings;
  // Fifteen languages, each in its own script; the ones no native reader has read yet say "Beta".
  const options: PickerOption[] = LOCALES.map((l) => ({
    id: l,
    label: LOCALE_META[l].label,
    lang: LOCALE_META[l].htmlLang,
    chip: LOCALE_META[l].beta ? <Status kind="beta">{land.status.beta}</Status> : undefined,
    textValue: LOCALE_META[l].beta
      ? `${LOCALE_META[l].label} (${land.status.beta})`
      : LOCALE_META[l].label,
  }));
  return (
    <PreferencePicker
      className={className}
      popoverClassName={popoverClassName}
      label={preferences.languageLabel}
      options={options}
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
