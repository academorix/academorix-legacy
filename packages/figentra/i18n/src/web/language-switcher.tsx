import { Check, Globe } from "@gravity-ui/icons";
import { Autocomplete, Header, ListBox, SearchField, type Key } from "@heroui/react";
import { useMemo, useState } from "react";

import type { ResolvedLocale } from "../core/define-locales";
import {
  filterLanguageGroups,
  languageGroups,
  languageSpeech,
  type LanguageListInput,
  type LanguageRow,
} from "../core/language-switcher";

/*
 * THE language switcher for every web app (console, Ops, Oversight, sites, landing, help). Spec:
 * LANGUAGE-SWITCHER-SPEC.md, pattern: docs/standards/ui.md "Language switcher". The list and the
 * search are the model in ../core/language-switcher.ts; this draws them with HeroUI v3.
 *
 *   trigger   a quiet secondary control: globe + the current language in its OWN name; never lime
 *   list      a search field first (native name, translated name, English name, code), a
 *             "Suggested" group (current, academy, device), then "All languages"
 *   row       native name first (own `lang` and `dir`), the reader's name muted and smaller
 *   current   the check at the inline-end edge (the readable accent, `text-mark`) and a slanted
 *             lime bar at the inline-start edge: the only lime fill in the list
 *   no flags, no regions, no "beta"; 40 px rows, at most 8 rows then it scrolls, 300 px wide
 *
 * Controlled: the app owns the choice (`value`, `onChange`) and where it is saved (the member;
 * before sign-in, the device). The words come from the app's own catalogue.
 */

export interface LanguageSwitcherWords {
  /** "Language": the control's and the list's accessible name. */
  label: string;
  /** The trigger's accessible name for the current language ("Language: English"). */
  triggerLabel: (currentName: string) => string;
  /** The search field's placeholder and name ("Search languages"). */
  search: string;
  noMatches: string;
  /** Group labels: "Suggested", "All languages". */
  suggested: string;
  allLanguages: string;
  /** The word a screen reader adds to the current row ("selected"). */
  selected: string;
}

export interface LanguageSwitcherProps {
  /** The pickable locales: `LocaleSet.list()` (QA pseudo-locales are not in it). */
  locales: readonly Pick<ResolvedLocale, "code" | "label" | "nativeLabel" | "dir">[];
  /** The language in use. */
  value: string;
  onChange: (code: string) => void;
  words: LanguageSwitcherWords;
  /** The academy's language, inside an academy. */
  academy?: string | null;
  /** Default: the browser's `navigator.languages`, read when the list opens. */
  device?: LanguageListInput["device"];
  /** The reader's language for the second names and the sort (default: `value`). */
  reader?: string;
  nameIn?: LanguageListInput["nameIn"];
  /**
   * `header` a bordered quiet control (icon only when `compact`); `footer` a link-style trigger
   * for the website footer; `row` a full-width settings row.
   */
  variant?: "header" | "footer" | "row";
  compact?: boolean;
  className?: string;
}

const TRIGGER_CLASS: Record<NonNullable<LanguageSwitcherProps["variant"]>, string> = {
  header: "gap-2",
  footer:
    "h-auto min-h-11 gap-2 border-0 bg-transparent px-0 text-muted shadow-none hover:text-foreground sm:min-h-0",
  row: "w-full justify-between gap-2",
};

function GroupLabel({ children }: { children: string }) {
  // The boards' section label: a lime slash, then small uppercase tracked text.
  return (
    <Header className="flex items-center gap-1.5 px-3 pt-2 pb-1 text-xs font-medium tracking-widest text-muted uppercase">
      <span aria-hidden className="text-mark">
        /
      </span>
      {children}
    </Header>
  );
}

/** The same language can sit in both groups, so the Suggested copy has its own id. */
const SUGGESTED_PREFIX = "suggested:";

function Row({
  row,
  selectedWord,
  suggested = false,
}: {
  row: LanguageRow;
  selectedWord: string;
  suggested?: boolean;
}) {
  return (
    <ListBox.Item
      className="relative min-h-10"
      id={suggested ? `${SUGGESTED_PREFIX}${row.code}` : row.code}
      textValue={languageSpeech(row, selectedWord)}
    >
      {row.current ? (
        // The brand's slanted bar, only on the current row; it leans the other way in RTL.
        <span
          aria-hidden
          className="absolute inset-y-2 start-0 w-1 -skew-x-12 rounded-full bg-accent rtl:skew-x-12"
        />
      ) : null}
      <span className="flex min-w-0 flex-1 flex-col ps-1">
        {/* Shrunk to its text, so a name in the other direction still sits at the list's start. */}
        <span className="type-body max-w-full self-start truncate" dir={row.dir} lang={row.code}>
          {row.native}
        </span>
        {row.translated ? (
          <span className="type-small truncate text-muted">{row.translated}</span>
        ) : null}
      </span>
      {row.current ? (
        // The check at the inline-end edge in the readable accent (`text-mark`: lime is never an icon
        // on a light surface, ui.md 4), drawn on both copies of the current row.
        <Check aria-hidden className="size-4 shrink-0 text-mark" />
      ) : null}
    </ListBox.Item>
  );
}

export function LanguageSwitcher({
  locales,
  value,
  onChange,
  words,
  academy,
  device,
  reader,
  nameIn,
  variant = "header",
  compact = false,
  className,
}: LanguageSwitcherProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  const groups = useMemo(
    () =>
      languageGroups({
        locales,
        current: value,
        academy,
        // Read when the list opens, never on the server.
        device: device ?? (open && typeof navigator !== "undefined" ? navigator.languages : []),
        reader,
        nameIn,
      }),
    [locales, value, academy, device, reader, nameIn, open],
  );
  const visible = filterLanguageGroups(groups, query);
  const current = groups.all.find((r) => r.code === value);
  const triggerName = words.triggerLabel(current?.native ?? value);
  const showName = !(variant === "header" && compact);

  return (
    <Autocomplete<object, "single">
      allowsEmptyCollection
      aria-label={triggerName}
      className={className ?? (variant === "row" ? "w-full" : "w-auto")}
      data-testid="language-switcher"
      selectionMode="single"
      value={value}
      variant="secondary"
      onChange={(k: Key | null) => {
        const raw = k === null ? null : String(k);
        const next = raw?.startsWith(SUGGESTED_PREFIX) ? raw.slice(SUGGESTED_PREFIX.length) : raw;
        if (next && next !== value && locales.some((l) => l.code === next)) onChange(next);
      }}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setQuery("");
      }}
    >
      <Autocomplete.Trigger
        aria-label={triggerName}
        className={[
          TRIGGER_CLASS[variant],
          variant === "header" && compact ? "size-11 justify-center p-0 sm:size-9" : "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <Globe aria-hidden className="size-4 shrink-0" />
        <Autocomplete.Value className={showName ? undefined : "sr-only"}>
          {() => (
            <span dir={current?.dir} lang={value}>
              {current?.native ?? value}
            </span>
          )}
        </Autocomplete.Value>
        {showName && variant !== "footer" ? <Autocomplete.Indicator /> : null}
      </Autocomplete.Trigger>
      <Autocomplete.Popover className="w-[300px] max-w-[calc(100vw-2rem)]" placement="bottom end">
        <Autocomplete.Filter inputValue={query} onInputChange={setQuery}>
          <SearchField autoFocus aria-label={words.search} variant="secondary">
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input className="text-base sm:text-sm" placeholder={words.search} />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
          <ListBox
            aria-label={words.label}
            // 8 rows of 40 px, then it scrolls inside.
            className="max-h-80 overflow-y-auto"
            renderEmptyState={() => (
              <p className="type-small px-3 py-2 text-muted" role="status">
                {words.noMatches}
              </p>
            )}
          >
            {visible.suggested.length > 0 ? (
              <ListBox.Section>
                <GroupLabel>{words.suggested}</GroupLabel>
                {visible.suggested.map((r) => (
                  <Row key={`s-${r.code}`} row={r} selectedWord={words.selected} suggested />
                ))}
              </ListBox.Section>
            ) : null}
            {visible.all.length > 0 ? (
              <ListBox.Section>
                <GroupLabel>{words.allLanguages}</GroupLabel>
                {visible.all.map((r) => (
                  <Row key={r.code} row={r} selectedWord={words.selected} />
                ))}
              </ListBox.Section>
            ) : null}
          </ListBox>
        </Autocomplete.Filter>
      </Autocomplete.Popover>
    </Autocomplete>
  );
}
