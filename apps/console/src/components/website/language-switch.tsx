import { ChevronDown, Globe, Plus } from "@gravity-ui/icons";
import { Autocomplete, Chip, ListBox, SearchField, type Key } from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState, type ReactNode } from "react";

import { useT } from "@/components/i18n/i18n";

import { EditorSegment } from "./editor-bits";
import {
  SEGMENT_MAX_LANGUAGES,
  filterLanguageCodes,
  isBetaLanguage,
  languageInfo,
} from "./languages.ts";

/*
 * Choosing a language in the Website editor (no board draws fifteen languages yet; the pattern is
 * the platform's language menu, `components/platform/language-menu.tsx`, and ui.md "Choosing a
 * value: one picker, chosen by case"):
 *   LanguageSwitch  which language of the page text is being written: a segmented control for up
 *                   to four languages (the board's EN / ع / RU), the searchable menu beyond.
 *   LanguageAdd     add a language to the site from the languages not on yet.
 *   BetaTag         the platform's Beta chip (`common.languageBeta`), on the twelve languages no
 *                   native reader has read yet. Only the editor shows it, never the public site.
 * Every language is written in its own script, with its English name under it in a menu; there are
 * no flags. A language's own script carries `lang` and `dir`, so Urdu and Persian read right to
 * left inside the left-to-right editor.
 */

/** The platform's Beta chip, for a language no native reader has read yet. */
export function BetaTag({ code }: { code: string }) {
  const t = useT();
  if (!isBetaLanguage(code)) return null;
  return (
    <Chip size="sm" variant="soft">
      {t("common.languageBeta")}
    </Chip>
  );
}

/** A language's name in the console's own language ("Hindi", "الهندية", "хинди"): for sentences. */
export function useLanguageName(): (code: string) => string {
  const t = useT();
  return (code) => t.dynamic(`console.website.language.name.${code}`, languageInfo(code).english);
}

interface Row {
  id: string;
  hint: string | null;
}

/** The searchable list of languages inside a popover (the platform's language menu, reused). */
function LanguageList({
  rows,
  query,
  onQuery,
  searchable,
  label,
}: {
  rows: readonly Row[];
  query: string;
  onQuery: (q: string) => void;
  searchable: boolean;
  label: string;
}) {
  const t = useT();
  const visible = useMemo(() => {
    const keep = new Set(
      filterLanguageCodes(
        rows.map((r) => r.id),
        query,
      ),
    );
    return rows.filter((r) => keep.has(r.id));
  }, [rows, query]);
  return (
    <Autocomplete.Filter inputValue={query} onInputChange={onQuery}>
      {searchable ? (
        <SearchField autoFocus aria-label={t("console.language.search")} variant="secondary">
          <SearchField.Group>
            <SearchField.SearchIcon />
            <SearchField.Input placeholder={t("console.language.search")} />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
      ) : null}
      <ListBox
        aria-label={label}
        className="max-h-80 overflow-y-auto"
        renderEmptyState={() => (
          <p className="type-small px-3 py-2 text-muted" role="status">
            {t("console.picker.noMatches")}
          </p>
        )}
      >
        {visible.map((r) => {
          const i = languageInfo(r.id);
          return (
            <ListBox.Item key={r.id} id={r.id} textValue={`${i.native} ${i.english}`}>
              <span className="flex min-w-0 flex-1 items-center gap-3">
                <span className="flex min-w-0 flex-col">
                  <span className="type-body truncate font-medium!" dir={i.dir} lang={i.code}>
                    {i.native}
                  </span>
                  <span className="type-small truncate text-muted">
                    {r.hint ? `${i.english} · ${r.hint}` : i.english}
                  </span>
                </span>
                <BetaTag code={r.id} />
              </span>
              <ListBox.ItemIndicator />
            </ListBox.Item>
          );
        })}
      </ListBox>
    </Autocomplete.Filter>
  );
}

/**
 * The language being written. Up to four languages are a segmented control with a short mark each;
 * more are one menu that shows the language in its own script and searches the rest.
 */
export function LanguageSwitch({
  locales,
  value,
  onChange,
  ariaLabel,
  hint,
  className,
  asMenu = false,
}: {
  locales: readonly string[];
  value: string;
  onChange: (code: string) => void;
  ariaLabel: string;
  /** A short line under a language in the menu ("4 texts missing"); not shown in the segments. */
  hint?: (code: string) => string | null;
  className?: string;
  /** Always the one menu, never the segmented control (the toolbar's language chooser). */
  asMenu?: boolean;
}) {
  const [query, setQuery] = useState("");
  const rows = useMemo(
    () => locales.map((id) => ({ id, hint: hint?.(id) ?? null })),
    [locales, hint],
  );
  if (!asMenu && locales.length <= SEGMENT_MAX_LANGUAGES)
    return (
      <EditorSegment<string>
        ariaLabel={ariaLabel}
        className={className}
        options={locales.map((id) => {
          const i = languageInfo(id);
          return {
            id,
            label: (
              <span dir={i.dir} lang={id}>
                {i.mark}
              </span>
            ),
            textValue: i.native,
          };
        })}
        value={value}
        onChange={onChange}
      />
    );
  const current = languageInfo(value);
  return (
    <Autocomplete<object, "single">
      allowsEmptyCollection
      aria-label={`${ariaLabel}: ${current.native}`}
      className={clsx("w-auto", className)}
      selectionMode="single"
      value={value}
      variant="secondary"
      onChange={(k: Key | null) => {
        if (k !== null) onChange(String(k));
      }}
      onOpenChange={(open) => {
        if (open) setQuery("");
      }}
    >
      <Autocomplete.Trigger
        aria-label={`${ariaLabel}: ${current.native}`}
        className={clsx("gap-2", asMenu ? "h-8" : "h-9")}
      >
        <Globe aria-hidden className="size-4 shrink-0" />
        <Autocomplete.Value>
          {() => (
            <span className="inline-flex items-center gap-1.5">
              <span
                className={asMenu ? "@max-[44rem]:hidden" : undefined}
                dir={current.dir}
                lang={current.code}
              >
                {current.native}
              </span>
              {asMenu ? (
                <span
                  aria-hidden
                  className="hidden @max-[44rem]:inline"
                  dir={current.dir}
                  lang={current.code}
                >
                  {current.mark}
                </span>
              ) : null}
              <BetaTag code={value} />
            </span>
          )}
        </Autocomplete.Value>
        <Autocomplete.Indicator />
      </Autocomplete.Trigger>
      <Autocomplete.Popover className="min-w-72" placement="bottom start">
        <LanguageList
          label={ariaLabel}
          query={query}
          rows={rows}
          searchable={locales.length > 7}
          onQuery={setQuery}
        />
      </Autocomplete.Popover>
    </Autocomplete>
  );
}

/**
 * "Add a language": the languages not on yet, each in its own script with its English name, the
 * Beta chip on the twelve not yet read by a native reader. Choosing one calls `onAdd`; the caller
 * asks the one honest question first when it is the academy's first Beta language.
 */
export function LanguageAdd({
  available,
  onAdd,
  label,
  placeholder,
  isDisabled,
}: {
  available: readonly string[];
  onAdd: (code: string) => void;
  label: string;
  placeholder: ReactNode;
  isDisabled?: boolean;
}) {
  const [query, setQuery] = useState("");
  const rows = useMemo(() => available.map((id) => ({ id, hint: null })), [available]);
  return (
    <Autocomplete<object, "single">
      allowsEmptyCollection
      aria-label={label}
      className="w-full"
      data-testid="language-add"
      isDisabled={isDisabled || available.length === 0}
      selectionMode="single"
      value={null}
      variant="secondary"
      onChange={(k: Key | null) => {
        if (k !== null) onAdd(String(k));
      }}
      onOpenChange={(open) => {
        if (open) setQuery("");
      }}
    >
      <Autocomplete.Trigger aria-label={label} className="gap-2">
        <Plus aria-hidden className="size-4 shrink-0" />
        <Autocomplete.Value>
          {() => <span className="text-muted">{placeholder}</span>}
        </Autocomplete.Value>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-muted" />
      </Autocomplete.Trigger>
      <Autocomplete.Popover className="min-w-72" placement="bottom start">
        <LanguageList
          label={label}
          query={query}
          rows={rows}
          searchable={available.length > 7}
          onQuery={setQuery}
        />
      </Autocomplete.Popover>
    </Autocomplete>
  );
}
