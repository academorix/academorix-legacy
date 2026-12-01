"use client";

/**
 * The hub's search and kind filters (board LandResources masthead; the empty search is board
 * LandResourceStates 5). They work on the page that is already drawn: a card that does not match
 * is hidden (`data-rs-hidden`), a section left with no card too, and the filter is kept in the
 * address (`/resources?type=playbooks`, the menus' links), so it opens on that filter. Without
 * JavaScript every card shows.
 *
 * While a search is typed the chips count what it found. When nothing is found the page says so
 * in the slot under the masthead (`#rs-empty-slot`): what was searched, two resources that may be
 * what the visitor was after, and one press to clear the search.
 */
import { ArrowRight, FileText, Magnifier, Xmark } from "@gravity-ui/icons";
import { Label, SearchField, Tag, TagGroup } from "@heroui/react";
import Link from "@/src/components/land/kit/page-link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { fill } from "@/src/constants/marketing/copy.constant";

type Kind = "all" | "articles" | "playbooks" | "templates";
type Counts = Record<Exclude<Kind, "all">, number>;

export interface HubControlsWords {
  search: string;
  /** Under the empty search's title: what to try. */
  searchEmpty: string;
  /** `{query}`. */
  emptyTitle: string;
  /** The press that clears the search; also the clear button's accessible name. */
  clear: string;
  filters: string;
  all: string;
  articles: string;
  playbooks: string;
  templates: string;
}

/** A resource offered when nothing matches. */
export interface HubSuggestion {
  key: string;
  href: string;
  title: string;
  /** "Template, 3 pages". */
  meta: string;
}

const KINDS: readonly Exclude<Kind, "all">[] = ["articles", "playbooks", "templates"];

/** What the filter and the query rule out, and what the query alone finds, by kind. */
function scan(kind: Kind, query: string) {
  const q = query.trim().toLocaleLowerCase();
  const found: Counts = { articles: 0, playbooks: 0, templates: 0 };
  let shown = 0;
  const rows: { el: HTMLElement; ok: boolean }[] = [];
  for (const el of document.querySelectorAll<HTMLElement>("[data-rs-item]")) {
    const own = el.dataset.rsItem as string;
    const matches = !q || (el.dataset.rsText ?? "").includes(q);
    if (matches && own in found) found[own as keyof Counts] += 1;
    const ok = (kind === "all" || own === kind) && matches;
    if (ok) shown += 1;
    rows.push({ el, ok });
  }
  return { shown, found, rows };
}

/** Hide what the filter and the query rule out, and a section left with no card. */
function apply(kind: Kind, query: string) {
  for (const { el, ok } of scan(kind, query).rows) el.toggleAttribute("data-rs-hidden", !ok);
  for (const sec of document.querySelectorAll<HTMLElement>("[data-rs-sec]")) {
    const any = sec.querySelector("[data-rs-item]:not([data-rs-hidden])");
    sec.toggleAttribute("data-rs-hidden", !any);
  }
}

const subscribe = () => () => {};

/**
 * True once the hub's page (its empty-state slot, and the cards beside it) is in the DOM. False in
 * the server and hydrating render, so the markup matches, and false in the first render of a
 * client-side navigation, where the page is only in the DOM after that render has committed:
 * React reads the snapshot again after commit and renders once more.
 */
function useSlotReady() {
  return useSyncExternalStore(
    subscribe,
    () => document.getElementById("rs-empty-slot") !== null,
    () => false,
  );
}

/**
 * The filter, the search and what they find. Once the page is in the DOM the address's filter is
 * read, the slot for the empty state is found, and the counts come from the cards already drawn.
 */
function useHubFilter(counts: Counts) {
  const ready = useSlotReady();
  const [kind, setKind] = useState<Kind>("all");
  const [query, setQuery] = useState("");
  const [addressRead, setAddressRead] = useState(false);
  // Open on the address's filter (`?type=`), once.
  if (ready && !addressRead) {
    setAddressRead(true);
    const t = new URLSearchParams(window.location.search).get("type");
    if (t && (KINDS as readonly string[]).includes(t)) setKind(t as Kind);
  }
  const slot = ready ? document.getElementById("rs-empty-slot") : null;
  const tally = useMemo(() => (ready ? scan(kind, query) : null), [ready, kind, query]);

  // Hide what the filter and the query rule out; leave the page as drawn when the component goes.
  useEffect(() => {
    apply(kind, query);
  }, [kind, query]);
  useEffect(() => () => apply("all", ""), []);

  return {
    kind,
    setKind,
    query,
    setQuery,
    slot,
    empty: tally ? tally.shown === 0 : false,
    found: tally ? tally.found : counts,
  };
}

export function HubControls({
  words,
  counts,
  suggestions,
}: {
  words: HubControlsWords;
  counts: Counts;
  suggestions: HubSuggestion[];
}) {
  const { kind, setKind, query, setQuery, slot, empty, found } = useHubFilter(counts);
  const searchInput = useRef<HTMLInputElement>(null);

  const choose = useCallback(
    (k: Kind) => {
      setKind(k);
      const url = new URL(window.location.href);
      if (k === "all") url.searchParams.delete("type");
      else url.searchParams.set("type", k);
      window.history.replaceState(window.history.state, "", url);
    },
    [setKind],
  );

  const clear = () => {
    setQuery("");
    searchInput.current?.focus();
  };

  const searching = query.trim() !== "";
  const shownCount = (k: Exclude<Kind, "all">) => (searching ? found[k] : counts[k]);
  const total = KINDS.reduce((n, k) => n + found[k], 0);
  const emptyFor = searching ? query.trim() : kind === "all" ? "" : words[kind];

  return (
    <div className="rs-mast-r">
      <SearchField
        aria-label={words.search}
        autoComplete="off"
        className="rs-find"
        value={query}
        onChange={setQuery}
      >
        <Label className="sr-only">{words.search}</Label>
        <SearchField.Group>
          <SearchField.SearchIcon />
          <SearchField.Input ref={searchInput} placeholder={words.search} />
          <SearchField.ClearButton aria-label={words.clear} />
        </SearchField.Group>
      </SearchField>
      <TagGroup
        aria-label={words.filters}
        disallowEmptySelection
        selectedKeys={new Set([kind])}
        selectionMode="single"
        size="lg"
        onSelectionChange={(keys) => {
          const k = keys === "all" ? null : [...keys][0];
          if (k === "all" || (KINDS as readonly unknown[]).includes(k)) choose(k as Kind);
        }}
      >
        <TagGroup.List className="rs-chips md:justify-end">
          {(["all", ...KINDS] as const).map((k) => (
            <Tag key={k} id={k} textValue={k === "all" ? words.all : words[k]}>
              {k === "all" ? words.all : words[k]}
              {k === "all" ? (
                searching ? (
                  <small className="opacity-70">{total}</small>
                ) : null
              ) : (
                <small className="opacity-70">{shownCount(k)}</small>
              )}
            </Tag>
          ))}
        </TagGroup.List>
      </TagGroup>
      {slot
        ? createPortal(
            empty ? (
              <div className="fs-empty">
                <span aria-hidden="true" className="fs-tile" data-tone="ok">
                  <Magnifier />
                </span>
                <h2 className="fs-empty-t">{fill(words.emptyTitle, { query: emptyFor })}</h2>
                <p className="fs-empty-b">{words.searchEmpty}</p>
                {suggestions.length ? (
                  <ul className="fs-sugg">
                    {suggestions.map((s) => (
                      <li key={s.key}>
                        <Link className="fs-sugg-a" href={s.href}>
                          <span
                            aria-hidden="true"
                            className="fs-tile"
                            data-size="sm"
                            data-tone="ok"
                          >
                            <FileText />
                          </span>
                          <span className="fs-sugg-txt">
                            <b>{s.title}</b>
                            <small>{s.meta}</small>
                          </span>
                          <ArrowRight
                            aria-hidden="true"
                            className="fs-sugg-arrow rtl:-scale-x-100"
                          />
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {searching ? (
                  <button className="fs-clear" type="button" onClick={clear}>
                    <Xmark aria-hidden="true" />
                    {words.clear}
                  </button>
                ) : null}
              </div>
            ) : null,
            slot,
          )
        : null}
    </div>
  );
}
