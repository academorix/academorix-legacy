"use client";

/**
 * The store home's search in the ink band (ACA-2603, wave a3; boards AppsStoreHome "Search apps or
 * services, like Odoo or Meta" with the `/` key cap and "Try Odoo, Meta, Twilio", and
 * AppsStoreRequest "Results for Zoom"): a HeroUI search field that finds an app by what a person
 * calls it, in English or Arabic: its name, the partner it works with, another way of writing that
 * partner, a word for what it does, or the outside service that processes its data
 * (`src/functions/apps-store/search.function.ts`, folding case, accents and the Arabic letter forms of
 * `search-normalise.ts`).
 *
 * The index is the catalogue's, built on the server (`src/functions/apps-store/search-data.function.ts`) and handed in
 * as plain data, so the search runs in the browser: no request, no tenant, no session, and what is
 * typed goes nowhere (never to a server, never to analytics). It filters as you type (250 ms,
 * apps/academorix/docs/src/internal/standards/ui.md 5g.7) and says what it searched.
 *
 * Under the field, the partners to try search for that partner at once. Results sit under the
 * band: each app found with its name, the status the shelves give it (a Coming app is found and
 * shows as Coming), its line, and "Works with Meta" when a partner's name found it; never a price,
 * an install action, a rating or a count of installs. An empty result (board AppsStoreRequest,
 * ACA-2607) is one surface: the store's apps and plans tile, "No app works with Zoom yet", Request an
 * app (the page's request dialog opens with the typed name as the tool, `requestPrefill`) and the way
 * back to every app, then the categories as chips under "Or browse by category". The one key printed
 * in the field focuses it from anywhere on the page that is not already a field.
 *
 * The shelves below stay as they are: without script the field finds nothing and the page is still
 * the whole store. Every word is the section's (`appsStoreHome.search`); typed text sits in `<bdi>`,
 * so a change of script never reorders the line.
 *
 * The store's other pages (ACA-2604; board AppsStoreCategory) carry the same search in the header:
 * `StoreSearchProvider` holds the one state, `StoreHeaderSearch` is the narrower field (no key cap
 * drawn, no partners to try), `StoreSearchResults` shows the same results under the header, and
 * `StoreSearchBrowse` wraps the page's own parts, which step aside while a search shows.
 */
import { ArrowRight, PaperPlane } from "@gravity-ui/icons";
import { Button, Kbd, Label, Link, SearchField } from "@heroui/react";
import {
  Fragment,
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

import {
  SEARCH_DEBOUNCE_MS,
  requestPrefill,
  searchStore,
  type StoreSearchIndex,
  type StoreSearchResult,
} from "@/src/functions/apps-store/search.function";
import type { AppsStoreSearchWords } from "@/src/constants/marketing/content";

import { AppTile } from "../../kit/app-tile";
import { openStoreRequest } from "./request-dialog";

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

/** A category as the empty result offers it: a chip linking to its page. */
export interface StoreSearchCategory {
  key: string;
  name: string;
  href: string;
}

/** A pattern with its `{token}`s filled by nodes. */
function fill(pattern: string, values: Readonly<Record<string, ReactNode>>): ReactNode[] {
  return pattern.split(/(\{[a-z]+\})/u).map((part, i) => {
    const key = part.startsWith("{") && part.endsWith("}") ? part.slice(1, -1) : null;
    const value = key === null ? undefined : values[key];
    return <Fragment key={`${i}-${part}`}>{value === undefined ? part : value}</Fragment>;
  });
}

/** The search's one state: what is typed, what was searched (after the pause) and its result. */
interface SearchState {
  value: string;
  result: StoreSearchResult;
  /** What is typed; the search runs after the pause. */
  type: (text: string) => void;
  /** Searches at once: Enter, or a partner to try. */
  run: (text: string) => void;
  clear: () => void;
}

function useSearchState(index: StoreSearchIndex): SearchState {
  const [value, setValue] = useState("");
  const [applied, setApplied] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setApplied(value), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [value]);

  const result = useMemo(() => searchStore(index, applied), [index, applied]);
  return useMemo(
    () => ({
      value,
      result,
      type: setValue,
      run: (text: string) => {
        setValue(text);
        setApplied(text);
      },
      clear: () => {
        setValue("");
        setApplied("");
      },
    }),
    [value, result],
  );
}

/** The one key printed in the field focuses it from anywhere on the page that is not a field. */
function useFocusKey(key: string, input: RefObject<HTMLInputElement | null>) {
  useEffect(() => {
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
  }, [key, input]);
}

/**
 * What was searched and what it found: "Results for {query}", each app found with its name, its
 * status and its line (and "Works with Meta" when a partner's name found it), or the empty result:
 * the request (the dialog opens with the typed name), the way back to every app and the categories.
 */
function SearchResultsView({
  words,
  state,
  cards,
  categories,
}: {
  words: AppsStoreSearchWords;
  state: SearchState;
  cards: readonly StoreSearchCard[];
  categories: readonly StoreSearchCategory[];
}) {
  const { result, clear } = state;
  const tool = requestPrefill(result);
  const uid = useId();
  const byId = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);
  const found = result.hits.flatMap((hit) => {
    const card = byId.get(hit.id);
    return card ? [{ hit, card }] : [];
  });
  const typed = (
    <b className="font-semibold">
      <bdi>{result.query}</bdi>
    </b>
  );

  return (
    <>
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
          ) : tool === null ? null : (
            <>
              <section aria-labelledby={`${uid}-empty`} className="as-rq-res">
                <AppTile
                  className="as-rq-res-tile max-sm:hidden"
                  name="apps-and-plans"
                  size={200}
                />
                <AppTile className="as-rq-res-tile sm:hidden" name="apps-and-plans" size={96} />
                <div className="as-rq-res-words">
                  <h2 className="as-rq-res-t" id={`${uid}-empty`}>
                    {fill(words.empty.title, { query: typed })}
                  </h2>
                  <p className="as-rq-res-b">{words.empty.body}</p>
                  <span className="flex flex-wrap items-center gap-2">
                    {/* states: a HeroUI Button, which carries its own hover, press and focus ring */}
                    <Button
                      data-cta="cta.store.search.request"
                      variant="secondary"
                      onPress={() => openStoreRequest(tool)}
                    >
                      <PaperPlane aria-hidden="true" className="size-4 rtl:-scale-x-100" />
                      {words.empty.request}
                    </Button>
                    {/* states: a HeroUI Button, which carries its own hover, press and focus ring */}
                    <Button variant="ghost" onPress={clear}>
                      {fill(words.empty.seeAll, { count: cards.length })}
                      <ArrowRight aria-hidden="true" className="size-4 rtl:-scale-x-100" />
                    </Button>
                  </span>
                </div>
              </section>
              {categories.length > 0 ? (
                <nav aria-labelledby={`${uid}-browse`} className="as-rq-browse">
                  <h2 className="as-rq-browse-t" id={`${uid}-browse`}>
                    {words.empty.browse}
                  </h2>
                  <ul className="as-rq-chips">
                    {categories.map((c) => (
                      <li key={c.key}>
                        {/* states: a HeroUI Link, which carries its own hover, press and focus ring */}
                        <Link className="as-rq-chip" href={c.href}>
                          {c.name}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </nav>
              ) : null}
            </>
          )}
        </div>
      )}
    </>
  );
}

export function StoreSearch({
  words,
  index,
  cards,
  examples,
  categories,
}: {
  words: AppsStoreSearchWords;
  /** The catalogue's index of the apps the page shows, built on the server. */
  index: StoreSearchIndex;
  /** Every app of the shelves, in their order (nothing is ranked). */
  cards: readonly StoreSearchCard[];
  /** The partners to try (the catalogue's `STORE_SEARCH_EXAMPLES`). */
  examples: readonly StoreSearchExample[];
  /** The store's categories, each a link to its page: the chips under an empty result. */
  categories: readonly StoreSearchCategory[];
}) {
  const state = useSearchState(index);
  const { value, type, run, clear } = state;
  const input = useRef<HTMLInputElement>(null);
  useFocusKey(words.key, input);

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
        <SearchField fullWidth autoComplete="off" value={value} onChange={type} onClear={clear}>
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

      <SearchResultsView categories={categories} cards={cards} state={state} words={words} />
    </div>
  );
}

/* ------------------------------------------------------- the store's other pages (ACA-2604) */

const SearchContext = createContext<SearchState | null>(null);

/** The search's state for a part drawn inside `StoreSearchProvider`; null outside it. */
const useSharedSearch = (): SearchState | null => useContext(SearchContext);

/** The one search state the header's field, the results and the page's own parts share. */
export function StoreSearchProvider({
  index,
  children,
}: {
  /** The catalogue's index of the store's apps, built on the server. */
  index: StoreSearchIndex;
  children: ReactNode;
}) {
  const state = useSearchState(index);
  return <SearchContext.Provider value={state}>{children}</SearchContext.Provider>;
}

/**
 * The header's field (board AppsStoreCategory): the same search in a narrower field, with the short
 * placeholder; the key still focuses it. No partners to try: the home's band has them.
 */
export function StoreHeaderSearch({
  words,
  className,
}: {
  words: AppsStoreSearchWords;
  className?: string;
}) {
  const state = useSharedSearch();
  const input = useRef<HTMLInputElement>(null);
  useFocusKey(words.key, input);
  if (!state) return null;
  const { value, type, run, clear } = state;
  return (
    <form
      aria-label={words.label}
      className={className}
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        run(value);
      }}
    >
      <SearchField fullWidth autoComplete="off" value={value} onChange={type} onClear={clear}>
        <Label className="sr-only">{words.label}</Label>
        <SearchField.Group>
          <SearchField.SearchIcon />
          <SearchField.Input
            ref={input}
            aria-keyshortcuts={words.key}
            enterKeyHint="search"
            placeholder={words.placeholderShort}
          />
          <SearchField.ClearButton />
        </SearchField.Group>
      </SearchField>
    </form>
  );
}

/** What the header's search found, under the header (nothing while nothing is searched). */
export function StoreSearchResults({
  words,
  cards,
  categories,
}: {
  words: AppsStoreSearchWords;
  /** Every app the search can find, as a result shows it. */
  cards: readonly StoreSearchCard[];
  /** The store's categories, each a link to its page: the chips under an empty result. */
  categories: readonly StoreSearchCategory[];
}) {
  const state = useSharedSearch();
  if (!state) return null;
  return (
    <div className="ld-wrap as-search-results">
      <SearchResultsView categories={categories} cards={cards} state={state} words={words} />
    </div>
  );
}

/** The page's own parts: they step aside while a search shows, and come back when it is cleared. */
export function StoreSearchBrowse({ children }: { children: ReactNode }) {
  const state = useSharedSearch();
  return <div hidden={state !== null && state.result.state !== "idle"}>{children}</div>;
}
