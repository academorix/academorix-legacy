import { Check, Globe } from "@gravity-ui/icons";
import { Autocomplete, Drawer, Header, ListBox, SearchField, type Key } from "@heroui/react";
import { useId, useMemo, useState, useSyncExternalStore } from "react";

import type { ResolvedLocale } from "../define-locales";
import {
  filterLanguageGroups,
  languageGroups,
  languageSpeech,
  type LanguageGroups,
  type LanguageListInput,
  type LanguageRow,
} from "../language-switcher";

/*
 * THE language switcher for every web app (console, Ops, Oversight, sites, landing, help). Spec:
 * LANGUAGE-SWITCHER-SPEC.md, pattern: apps/academorix/docs/src/internal/standards/ui.md "Language switcher". The list and the
 * search are the model in ../core/language-switcher.ts; this draws them with HeroUI v3.
 *
 *   trigger   a quiet secondary control: globe + the current language in its OWN name; never lime
 *   list      a search field first (native name, translated name, English name, code), a
 *             "Suggested" group (current, academy, device), then "All languages"
 *   row       native name first (own `lang` and `dir`), the reader's name muted and smaller
 *   current   the check at the inline-end edge (the readable accent, `text-mark`) and a slanted
 *             lime bar at the inline-start edge: the only lime fill in the list
 *   no flags, no regions, no "beta"; 40 px rows, at most 8 rows then it scrolls, 300 px wide
 *   phone     below the md breakpoint (768 px) nothing floats: the same trigger opens a full-height
 *             bottom sheet (HeroUI Drawer: title, close button, handle, the search field fixed at the
 *             top, 44 px rows, safe-area padding, focus trap and return, Escape) (ACA-2358)
 *
 * Controlled: the app owns the choice (`value`, `onChange`) and where it is saved (the member;
 * before sign-in, the device). The words come from the app's own catalogue.
 */

export interface LanguageSwitcherWords {
  /** "Language": the control's and the list's accessible name, and the phone sheet's title. */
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
  /**
   * The phone sheet's close button ("Close"). Pass it from the app's catalogue; without it the
   * button keeps the library's own name.
   */
  close?: string;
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

/** Below the md breakpoint the list opens as a bottom sheet (ACA-2358). */
export const PHONE_QUERY = "(max-width: 767.98px)";

function subscribePhone(fn: () => void) {
  const mq = window.matchMedia(PHONE_QUERY);
  mq.addEventListener("change", fn);
  return () => mq.removeEventListener("change", fn);
}

/** True at phone width. The server and the first render assume a wider screen. */
function usePhoneWidth() {
  return useSyncExternalStore(
    subscribePhone,
    () => window.matchMedia(PHONE_QUERY).matches,
    () => false,
  );
}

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

/** A row id (either copy) back to its language code. */
function codeOfKey(k: Key | null | undefined): string | null {
  if (k === null || k === undefined) return null;
  const raw = String(k);
  return raw.startsWith(SUGGESTED_PREFIX) ? raw.slice(SUGGESTED_PREFIX.length) : raw;
}

function Row({
  row,
  selectedWord,
  suggested = false,
  touch = false,
  onPress,
}: {
  row: LanguageRow;
  selectedWord: string;
  suggested?: boolean;
  /** The phone sheet's 44 px tap row. */
  touch?: boolean;
  onPress?: () => void;
}) {
  return (
    <ListBox.Item
      className={touch ? "relative min-h-11" : "relative min-h-10"}
      id={suggested ? `${SUGGESTED_PREFIX}${row.code}` : row.code}
      textValue={languageSpeech(row, selectedWord)}
      onPress={onPress}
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

/** The two groups (or the flat search result) as ListBox sections, shared by the popover and the sheet. */
function Sections({
  visible,
  words,
  touch = false,
  onCurrentPress,
}: {
  visible: LanguageGroups;
  words: LanguageSwitcherWords;
  touch?: boolean;
  onCurrentPress?: () => void;
}) {
  const press = (r: LanguageRow) => (r.current ? onCurrentPress : undefined);
  return (
    <>
      {visible.suggested.length > 0 ? (
        <ListBox.Section>
          <GroupLabel>{words.suggested}</GroupLabel>
          {visible.suggested.map((r) => (
            <Row
              key={`s-${r.code}`}
              row={r}
              selectedWord={words.selected}
              suggested
              touch={touch}
              onPress={press(r)}
            />
          ))}
        </ListBox.Section>
      ) : null}
      {visible.all.length > 0 ? (
        <ListBox.Section>
          <GroupLabel>{words.allLanguages}</GroupLabel>
          {visible.all.map((r) => (
            <Row
              key={r.code}
              row={r}
              selectedWord={words.selected}
              touch={touch}
              onPress={press(r)}
            />
          ))}
        </ListBox.Section>
      ) : null}
    </>
  );
}

/**
 * The phone sheet's inside: the search field fixed at the top, then the list that scrolls under it,
 * 44 px rows. Exported for the tests; apps use `LanguageSwitcher`, which opens it below md.
 */
export function LanguageSheetList({
  visible,
  value,
  query,
  onQuery,
  onPick,
  onClose,
  words,
  labelledBy,
}: {
  visible: LanguageGroups;
  value: string;
  query: string;
  onQuery: (q: string) => void;
  /** A language code other than `value`. */
  onPick: (code: string) => void;
  /** Pressing the current row confirms and closes. */
  onClose: () => void;
  words: LanguageSwitcherWords;
  /** The sheet title's id: the list's accessible name. */
  labelledBy?: string;
}) {
  return (
    <>
      <div className="shrink-0 px-4 pb-2">
        <SearchField aria-label={words.search} value={query} variant="secondary" onChange={onQuery}>
          <SearchField.Group className="min-h-11">
            <SearchField.SearchIcon />
            {/* 16 px so iOS never zooms the page on focus. */}
            <SearchField.Input className="text-base" placeholder={words.search} />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-separator pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <ListBox
          aria-label={labelledBy ? undefined : words.label}
          aria-labelledby={labelledBy}
          disallowEmptySelection
          renderEmptyState={() => (
            <p className="type-small px-4 py-3 text-muted" role="status">
              {words.noMatches}
            </p>
          )}
          // Both copies of the current row are selected (the check is drawn on both).
          selectedKeys={new Set([value, `${SUGGESTED_PREFIX}${value}`])}
          selectionMode="single"
          onSelectionChange={(keys) => {
            const picked = keys === "all" ? [] : [...keys].map(codeOfKey);
            const next = picked.find((c) => c !== null && c !== value);
            if (next) onPick(next);
          }}
        >
          <Sections touch visible={visible} words={words} onCurrentPress={onClose} />
        </ListBox>
      </div>
    </>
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
  const phone = usePhoneWidth();
  const headingId = useId();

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

  const choose = (next: string | null) => {
    if (next && next !== value && locales.some((l) => l.code === next)) onChange(next);
  };
  const setOpenState = (o: boolean) => {
    setOpen(o);
    if (o) setQuery("");
  };

  return (
    <>
      <Autocomplete<object, "single">
        allowsEmptyCollection
        aria-label={triggerName}
        className={className ?? (variant === "row" ? "w-full" : "w-auto")}
        data-testid="language-switcher"
        // On a phone the same trigger opens the sheet below; the popover never floats there.
        isOpen={open && !phone}
        selectionMode="single"
        value={value}
        variant="secondary"
        onChange={(k: Key | null) => choose(codeOfKey(k))}
        onOpenChange={setOpenState}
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
              <Sections visible={visible} words={words} />
            </ListBox>
          </Autocomplete.Filter>
        </Autocomplete.Popover>
      </Autocomplete>
      {phone ? (
        <Drawer.Backdrop isOpen={open} onOpenChange={setOpenState}>
          <Drawer.Content placement="bottom">
            <Drawer.Dialog
              aria-labelledby={headingId}
              className="flex h-[calc(100dvh-1rem)] max-h-[calc(100dvh-1rem)] flex-col px-0 pt-3 pb-0"
              data-testid="language-switcher-sheet"
            >
              <Drawer.Handle />
              <Drawer.CloseTrigger aria-label={words.close} />
              <Drawer.Header className="px-4 pe-14 pb-3">
                <Drawer.Heading id={headingId}>{words.label}</Drawer.Heading>
              </Drawer.Header>
              <LanguageSheetList
                labelledBy={headingId}
                query={query}
                value={value}
                visible={visible}
                words={words}
                onClose={() => setOpen(false)}
                onPick={(code) => {
                  setOpen(false);
                  choose(code);
                }}
                onQuery={setQuery}
              />
            </Drawer.Dialog>
          </Drawer.Content>
        </Drawer.Backdrop>
      ) : null}
    </>
  );
}
