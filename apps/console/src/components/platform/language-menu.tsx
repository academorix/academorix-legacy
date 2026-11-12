import { ACADEMORIX_LOCALES, type AcademorixLocale } from "@academorix/i18n/definitions";
import { Globe } from "@gravity-ui/icons";
import { Autocomplete, Chip, Header, ListBox, SearchField, type Key } from "@heroui/react";
import { useMemo, useState } from "react";

import { SHOW_QA_LOCALES, useI18n } from "@/lib/i18n";

import { filterLanguages, languageRows } from "./language-rows";

/*
 * The language control (spec 051 D5): a header combobox, never inside the account menu.
 * Choosing a language sets `lang` + `dir` on <html> (I18nProvider syncDocument).
 *
 * Each language is written in its own script with its English name under it and the current one
 * ticked. No flags: a flag is a country, and a language (Arabic) is spoken in many. The list is a
 * searchable combobox (native name, English name or code), so it keeps working when more languages
 * are added.
 */

export function LanguageMenu({
  className,
  compact = true,
}: {
  className?: string;
  /** Icon only (header tiers below 1024px and phones); wide shows the current language too. */
  compact?: boolean;
}) {
  const { t, locale, setLocale } = useI18n();
  const languages = ACADEMORIX_LOCALES.list({ includeQa: SHOW_QA_LOCALES });
  const rows = useMemo(() => languageRows(languages), [languages]);
  const [query, setQuery] = useState("");
  const visible = useMemo(() => filterLanguages(rows, query), [rows, query]);
  const current = rows.find((r) => r.id === locale);
  const name = t("console.shell.languageOf", { language: current?.label ?? locale });
  return (
    <Autocomplete<object, "single">
      allowsEmptyCollection
      aria-label={name}
      className={className ?? (compact ? "w-auto" : "w-40")}
      data-testid="language-menu"
      selectionMode="single"
      value={locale}
      variant="secondary"
      onChange={(k: Key | null) => {
        const next = k === null ? null : String(k);
        if (next && ACADEMORIX_LOCALES.isLocale(next)) setLocale(next as AcademorixLocale);
      }}
      onOpenChange={(open) => {
        if (open) setQuery("");
      }}
    >
      <Autocomplete.Trigger
        aria-label={name}
        className={compact ? "size-11 justify-center p-0 sm:size-9" : undefined}
      >
        <Globe aria-hidden className="size-4 shrink-0" />
        <Autocomplete.Value className={compact ? "sr-only" : undefined}>
          {() => <span lang={current?.pseudo ? undefined : locale}>{current?.label}</span>}
        </Autocomplete.Value>
        {compact ? null : <Autocomplete.Indicator />}
      </Autocomplete.Trigger>
      <Autocomplete.Popover className="min-w-72" placement="bottom end">
        <Autocomplete.Filter inputValue={query} onInputChange={setQuery}>
          <SearchField autoFocus aria-label={t("console.language.search")} variant="secondary">
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input placeholder={t("console.language.search")} />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
          <ListBox
            aria-label={t("console.shell.language")}
            className="max-h-80 overflow-y-auto"
            renderEmptyState={() => (
              <p className="type-small px-3 py-2 text-muted" role="status">
                {t("console.picker.noMatches")}
              </p>
            )}
          >
            <ListBox.Section>
              <Header>{t("console.shell.language")}</Header>
              {visible.map((l) => (
                <ListBox.Item key={l.id} id={l.id} textValue={`${l.label} ${l.description}`}>
                  <span className="flex min-w-0 flex-1 items-center gap-3">
                    <span className="flex min-w-0 flex-col">
                      <span
                        className="type-body truncate font-medium"
                        lang={l.pseudo ? undefined : l.id}
                      >
                        {l.label}
                      </span>
                      <span className="type-small truncate text-muted">{l.description}</span>
                    </span>
                    {l.beta ? (
                      <Chip size="sm" variant="soft">
                        {t("common.languageBeta")}
                      </Chip>
                    ) : null}
                  </span>
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox.Section>
          </ListBox>
        </Autocomplete.Filter>
      </Autocomplete.Popover>
    </Autocomplete>
  );
}
