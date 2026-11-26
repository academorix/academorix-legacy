"use client";

import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
} from "fumadocs-ui/components/ui/popover";
import { useI18n } from "fumadocs-ui/contexts/i18n";

import { COPY } from "@/lib/copy";
import { isLang, LANG_META, LANGS, type Lang } from "@/lib/i18n";

import { CheckIcon, ChevronDownIcon, GlobeIcon } from "./icons";
import { LANGUAGE_BUTTON, LANGUAGE_ROW } from "./switcher-style";

/** The label for the language button: it starts with the visible language name (WCAG 2.5.3). */
export function languageButtonLabel(current: string | undefined, choose: string): string {
  return current ? `${current}: ${choose}` : choose;
}

/** A language's name in the reader's language ("Arabic" on /en, "арабский" on /ru). */
function nameIn(code: Lang, reader: Lang): string {
  try {
    return new Intl.DisplayNames([reader], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/**
 * The language control in the sidebar foot (ACA-2350, the help centre's form of ACA-2285's
 * official switcher): a field-look button (globe, the native name, a chevron) that opens the list.
 * Each row shows the native name, written in its own language and direction, then the name in the
 * reader's language, muted; the current one takes the selected look, a check and `aria-current`.
 * Choosing one opens the same page in that language (Fumadocs' i18n context).
 */
export function HelpLanguageSelect() {
  const { locale, onChange } = useI18n();
  const reader: Lang = isLang(locale) ? locale : "en";
  const copy = COPY[reader];
  const current = LANG_META[reader].label;
  return (
    <Popover>
      <PopoverTrigger
        aria-label={languageButtonLabel(current, copy.chooseLanguage)}
        className={LANGUAGE_BUTTON}
      >
        <GlobeIcon className="size-4 shrink-0 text-fd-muted-foreground" />
        <span lang={reader}>{current}</span>
        <ChevronDownIcon className="ms-auto size-3.5 shrink-0 text-fd-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="flex w-(--radix-popover-trigger-width) min-w-60 flex-col gap-1 rounded-md bg-fd-popover p-1.5 backdrop-blur-none"
      >
        <p className="px-2.5 pt-1 pb-0.5 text-xs font-medium text-fd-muted-foreground">
          {copy.chooseLanguage}
        </p>
        {LANGS.map((lang) => {
          const on = lang === reader;
          const native = LANG_META[lang].label;
          const translated = nameIn(lang, reader);
          return (
            <PopoverClose
              key={lang}
              aria-current={on ? "true" : undefined}
              className={`${LANGUAGE_ROW} ${on ? "" : "text-fd-foreground"}`}
              onClick={() => onChange?.(lang)}
            >
              <span dir={LANG_META[lang].dir} lang={lang}>
                {native}
              </span>
              {translated !== native ? (
                <span className="text-xs text-fd-muted-foreground">{translated}</span>
              ) : null}
              {on ? <CheckIcon className="ms-auto size-4 shrink-0 text-(--mark)" /> : null}
            </PopoverClose>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}
