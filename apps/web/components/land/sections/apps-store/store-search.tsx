"use client";

/**
 * The store home's search in the ink band (ACA-2603, board AppsStore F1 "Shelves under an ink
 * band"): a HeroUI search field that finds an app or a provider among the apps the shelves hold,
 * by the name the page shows (`lib/apps-store/name-search.ts`: case, accents and Arabic vowel marks
 * folded). It filters as you type (250 ms) and says what it searched; the results sit under the
 * field with the status the shelves give each app (never a price, a rating or a count of installs);
 * an empty result keeps the typed name, offers the request with that name in it and a way back to
 * every app. The one
 * key printed in the field focuses it from anywhere on the page that is not already a field.
 *
 * The shelves below stay as they are: without script the field finds nothing and the page is
 * still the whole store. Every word is the section's (`appsStoreHome.search`).
 */
import { Button, Kbd, Label, SearchField } from "@heroui/react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { fillSearchLine, findByName, requestWithName } from "@/lib/apps-store/name-search";
import type { AppsStoreSearchWords } from "@/lib/marketing/content";

import { Cta } from "../../kit/cta";

/** One app the field can find: its key, the name the page shows and its status chip. */
export interface StoreSearchEntry {
  key: string;
  name: string;
  status: ReactNode;
}

/** How long the field waits after the last key before it searches (docs/standards/ui.md 5g.7). */
const SEARCH_DELAY_MS = 250;

export function StoreSearch({
  words,
  entries,
  locale,
  requestHref,
}: {
  words: AppsStoreSearchWords;
  /** Every app of the shelves, in their order (nothing is ranked). */
  entries: readonly StoreSearchEntry[];
  /** The page's language: the case is folded in it. */
  locale: string;
  /** Where the request band sends a request (the empty result offers it with the typed name). */
  requestHref: string;
}) {
  const [query, setQuery] = useState("");
  const [searched, setSearched] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => setSearched(query), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const key = words.key;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== key || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target;
      if (
        t instanceof HTMLElement &&
        (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName))
      )
        return;
      e.preventDefault();
      input.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [words.key]);

  const clear = () => {
    setQuery("");
    setSearched("");
  };
  const typed = searched.trim();
  const found = findByName(entries, typed, locale);
  const fill = (pattern: string, count: number) =>
    fillSearchLine(pattern, { query: typed, count: String(count) });

  return (
    <div className="flex flex-col gap-3">
      <form
        aria-label={words.label}
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setSearched(query);
        }}
      >
        <SearchField fullWidth autoComplete="off" value={query} onChange={setQuery} onClear={clear}>
          <Label className="sr-only">{words.label}</Label>
          <SearchField.Group className="h-12">
            <SearchField.SearchIcon />
            <SearchField.Input
              ref={input}
              className="text-base"
              enterKeyHint="search"
              placeholder={words.placeholder}
            />
            <SearchField.ClearButton />
            <Kbd aria-hidden="true" className="me-2">
              {words.key}
            </Kbd>
          </SearchField.Group>
        </SearchField>
      </form>

      <p aria-live="polite" className="sr-only">
        {typed === "" ? "" : fill(words.count, found.length)}
      </p>

      {typed === "" ? null : found.length > 0 ? (
        <div className="flex flex-col gap-2">
          <p className="font-semibold">{fill(words.results, found.length)}</p>
          <ul className="flex flex-col gap-2">
            {found.map((e) => (
              <li key={e.key} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-semibold">{e.name}</span>
                {e.status}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="font-semibold">{fill(words.empty.title, 0)}</p>
          <p className="text-muted">{words.empty.body}</p>
          <span className="flex flex-wrap items-center gap-2">
            <Cta
              href={requestWithName(requestHref, typed)}
              size="sm"
              track="cta.store.search.request"
              variant="secondary"
            >
              {words.empty.request}
            </Cta>
            {/* states: a HeroUI Button, which carries its own hover, press and focus ring */}
            <Button size="sm" variant="ghost" onPress={clear}>
              {fill(words.empty.seeAll, entries.length)}
            </Button>
          </span>
        </div>
      )}
    </div>
  );
}
