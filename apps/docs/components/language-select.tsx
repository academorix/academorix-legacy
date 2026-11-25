"use client";

import { ChevronDown, Globe } from "@gravity-ui/icons";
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
 * The button is the site's quiet field (40 px, 44 px on touch) with the site's icons: Fumadocs hands
 * in its own lucide icons as children, so they are replaced by the globe, the name and a chevron.
 */
export function HelpLanguageSelect({
  children: _fumadocsIcons,
  ...props
}: ComponentProps<typeof LanguageSelect>) {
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
    >
      <Globe aria-hidden="true" className="size-4 shrink-0 text-fd-muted-foreground" />
      <LanguageSelectText className="truncate" />
      <ChevronDown aria-hidden="true" className="ms-auto size-3.5 shrink-0 text-fd-muted-foreground" />
    </LanguageSelect>
  );
}

export const HelpLanguageSelectText = LanguageSelectText;
