"use client";

/**
 * The store home's search in the ink band (ACA-2603, wave a3; boards AppsStoreHome "Search apps or
 * services, like Odoo or Meta" with the `/` key cap and "Try Odoo, Meta, Twilio", and
 * AppsStoreRequest "Results for Zoom"): a HeroUI search field that finds an app by what a person
 * calls it, in English or Arabic: its name, the partner it works with, another way of writing that
 * partner, a word for what it does, or the outside service that processes its data
 * (`lib/apps-store/search.ts`, folding case, accents and the Arabic letter forms of
 * `search-normalise.ts`).
 *
 * The index is the catalogue's, built on the server (`lib/apps-store/search-data.ts`) and handed in
 * as plain data, so the search runs in the browser: no request, no tenant, no session, and what is
 * typed goes nowhere (never to a server, never to analytics). It filters as you type (250 ms,
 * docs/standards/ui.md 5g.7) and says what it searched.
 *
 * Under the field, the partners to try search for that partner at once. Results sit under the
 * band: each app found with its name, the status the shelves give it (a Coming app is found and
 * shows as Coming), its line, and "Works with Meta" when a partner's name found it; never a price,
 * an install action, a rating or a count of installs. An empty result keeps the typed name and hands
 * it to the request (the request band's address carries it; ACA-2607's request surface takes it
 * through `requestPrefill`), with a way back to every app. The one key printed in the field focuses
 * it from anywhere on the page that is not already a field.
 *
 * The shelves below stay as they are: without script the field finds nothing and the page is still
 * the whole store. Every word is the section's (`appsStoreHome.search`); typed text sits in `<bdi>`,
 * so a change of script never reorders the line.
 */
import { Button, Kbd, Label, SearchField } from "@heroui/react";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import {
  SEARCH_DEBOUNCE_MS,
  requestWithName,
  searchStore,
  type StoreSearchIndex,
} from "@/lib/apps-store/search";
import type { AppsStoreSearchWords } from "@/lib/marketing/content";

import { Cta } from "../../kit/cta";

/** One app as a result shows it: the page draws its status, so the words stay the catalogue's. */
export interface StoreSearchCard {
  /** The catalogue id (`odoo`, `own-domain`), the index's document id. */
  id: string;
  name: string;
  tagline: string;
  status: ReactNode;
}

/** A partner offered under the field: its product name and its mark, drawn by the page. */
export interface StoreSearchExample {
  key: string;
  name: string;
  mark: ReactNode;
}

/** A pattern with its `{token}`s filled by nodes. */
function fill(pattern: string, values: Readonly<Record<string, ReactNode>>): ReactNode[] {
  return pattern.split(/(\{[a-z]+\})/u).map((part, i) => {
    const key = part.startsWith("{") && part.endsWith("}") ? part.slice(1, -1) : null;
    const value = key === null ? undefined : values[key];
    return <Fragment key={`${i}-${part}`}>{value === undefined ? part : value}</Fragment>;
  });
}

export function StoreSearch({
  words,
  index,
  cards,
  examples,
  requestHref,
}: {
  words: AppsStoreSearchWords;
  /** The catalogue's index of the apps the page shows, built on the server. */
  index: StoreSearchIndex;
  /** Every app of the shelves, in their order (nothing is ranked). */
  cards: readonly StoreSearchCard[];
  /** The partners to try (the catalogue's `STORE_SEARCH_EXAMPLES`). */
  examples: readonly StoreSearchExample[];
  /** Where the request band sends a request (the empty result offers it with the typed name). */
  requestHref: string;
}) {
  const [value, setValue] = useState("");
  const [applied, setApplied] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => setApplied(value), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [value]);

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

  const result = useMemo(() => searchStore(index, applied), [index, applied]);
  const byId = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);
  const found = result.hits.flatMap((hit) => {
    const card = byId.get(hit.id);
    return card ? [{ hit, card }] : [];
  });

  /** Searches at once: Enter, or a partner to try. */
  const run = (text: string) => {
    setValue(text);
    setApplied(text);
  };
  const clear = () => run("");
  const typed = (
    <b className="font-semibold">
      <bdi>{result.query}</bdi>
    </b>
  );

  return (
    <div className="flex flex-col gap-3">
      <form
        aria-label={words.label}
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          run(value);
        }}
      >
        <SearchField fullWidth autoComplete="off" value={value} onChange={setValue} onClear={clear}>
          <Label className="sr-only">{words.label}</Label>
          <SearchField.Group className="h-12">
            <SearchField.SearchIcon />
            <SearchField.Input
              ref={input}
              aria-keyshortcuts={words.key}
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

      {examples.length > 0 ? (
        <div aria-label={words.try} className="flex flex-wrap items-center gap-2" role="group">
          <span aria-hidden="true" className="text-sm text-muted">
            {words.try}
          </span>
          {examples.map((example) => (
            // states: a HeroUI Button, which carries its own hover, press and focus ring
            <Button
              key={example.key}
              size="sm"
              variant="secondary"
              onPress={() => run(example.name)}
            >
              {example.mark}
              {example.name}
            </Button>
          ))}
        </div>
      ) : null}

      <p aria-live="polite" className="sr-only">
        {result.state === "idle" ? "" : fill(words.count, { count: found.length })}
      </p>

      {result.state === "idle" ? null : (
        <div className="flex flex-col gap-3">
          <p className="text-muted">{fill(words.results, { query: typed })}</p>

          {found.length > 0 ? (
            <ul className="flex flex-col gap-3">
              {found.map(({ hit, card }) => {
                const via =
                  hit.via.shown === null
                    ? null
                    : hit.via.field === "partner"
                      ? words.worksWith
                      : hit.via.field === "service"
                        ? words.uses
                        : null;
                return (
                  <li key={hit.id} className="flex flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-semibold">{card.name}</span>
                      {card.status}
                    </span>
                    <span className="text-muted">{card.tagline}</span>
                    {via === null ? null : (
                      <span className="text-sm text-muted">
                        {fill(via, { name: <bdi>{hit.via.shown}</bdi> })}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="flex flex-col gap-2">
              <p className="font-semibold">{fill(words.empty.title, { query: typed })}</p>
              <p className="text-muted">{words.empty.body}</p>
              <span className="flex flex-wrap items-center gap-2">
                <Cta
                  href={requestWithName(requestHref, result.request?.name ?? result.query)}
                  size="sm"
                  track="cta.store.search.request"
                  variant="secondary"
                >
                  {words.empty.request}
                </Cta>
                {/* states: a HeroUI Button, which carries its own hover, press and focus ring */}
                <Button size="sm" variant="ghost" onPress={clear}>
                  {fill(words.empty.seeAll, { count: cards.length })}
                </Button>
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
