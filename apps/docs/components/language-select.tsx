"use client";

import { useI18n } from "fumadocs-ui/contexts/i18n";
import {
  LanguageSelect,
  LanguageSelectText,
} from "fumadocs-ui/layouts/shared/slots/language-select";
import type { ComponentProps } from "react";

import { COPY } from "@/lib/copy";
import { isLang } from "@/lib/i18n";

import { LANGUAGE_BUTTON } from "./switcher-style";

/** The label for the language button: it starts with the visible language name (WCAG 2.5.3). */
export function languageButtonLabel(current: string | undefined, choose: string): string {
  return current ? `${current}: ${choose}` : choose;
}

/**
 * Fumadocs' language button labels itself "Choose a language" while it shows the language's name
 * ("English"), so its accessible name left out its visible text. The label here starts with the name.
 */
export function HelpLanguageSelect(props: ComponentProps<typeof LanguageSelect>) {
  const { locale, locales } = useI18n();
  const current = locales?.find((l) => l.locale === locale)?.name;
  return (
    <LanguageSelect
      {...props}
      className={`${props.className ?? ""} ${LANGUAGE_BUTTON}`}
      aria-label={languageButtonLabel(
        current,
        COPY[locale && isLang(locale) ? locale : "en"].chooseLanguage,
      )}
    />
  );
}

export const HelpLanguageSelectText = LanguageSelectText;
