"use client";

/**
 * The hub's search and kind filters (board LandResources masthead). They work on the page that is
 * already drawn: a card that does not match is hidden (`data-rs-hidden`), a section left with no
 * card too, and the filter is kept in the address (`/resources?type=playbooks`, the menus' links),
 * so it opens on that filter. Without JavaScript every card shows.
 */
import { Magnifier } from "@gravity-ui/icons";
import { useCallback, useEffect, useId, useState } from "react";

type Kind = "all" | "articles" | "playbooks" | "templates";

export interface HubControlsWords {
  search: string;
  searchEmpty: string;
  filters: string;
  all: string;
  articles: string;
  playbooks: string;
  templates: string;
}

const KINDS: readonly Exclude<Kind, "all">[] = ["articles", "playbooks", "templates"];

function apply(kind: Kind, query: string): number {
  const q = query.trim().toLocaleLowerCase();
  let shown = 0;
  for (const el of document.querySelectorAll<HTMLElement>("[data-rs-item]")) {
    const ok =
      (kind === "all" || el.dataset.rsItem === kind) &&
      (!q || (el.dataset.rsText ?? "").includes(q));
    el.toggleAttribute("data-rs-hidden", !ok);
    if (ok) shown += 1;
  }
  for (const sec of document.querySelectorAll<HTMLElement>("[data-rs-sec]")) {
    const any = sec.querySelector("[data-rs-item]:not([data-rs-hidden])");
    sec.toggleAttribute("data-rs-hidden", !any);
  }
  return shown;
}

export function HubControls({
  words,
  counts,
}: {
  words: HubControlsWords;
  counts: Record<Exclude<Kind, "all">, number>;
}) {
  const [kind, setKind] = useState<Kind>("all");
  const [query, setQuery] = useState("");
  const [empty, setEmpty] = useState(false);
  const id = useId();

  // Open on the address's filter (`?type=`), once.
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("type");
    if (t && (KINDS as readonly string[]).includes(t)) setKind(t as Kind);
  }, []);

  useEffect(() => {
    setEmpty(apply(kind, query) === 0);
  }, [kind, query]);

  // Leave the page as drawn when the component goes.
  useEffect(() => () => void apply("all", ""), []);

  const choose = useCallback((k: Kind) => {
    setKind(k);
    const url = new URL(window.location.href);
    if (k === "all") url.searchParams.delete("type");
    else url.searchParams.set("type", k);
    window.history.replaceState(window.history.state, "", url);
  }, []);

  return (
    <div className="rs-mast-r">
      <label className="rs-find" htmlFor={`${id}-q`}>
        <Magnifier aria-hidden="true" />
        <span className="sr-only">{words.search}</span>
        <input
          autoComplete="off"
          id={`${id}-q`}
          placeholder={words.search}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <div aria-label={words.filters} className="rs-chips" role="group">
        {(["all", ...KINDS] as const).map((k) => (
          <button
            key={k}
            aria-pressed={kind === k}
            className="ld-chip"
            type="button"
            onClick={() => choose(k)}
          >
            {k === "all" ? words.all : words[k]}
            {k === "all" ? null : <small>{counts[k]}</small>}
          </button>
        ))}
      </div>
      <p aria-live="polite" className={empty ? "rs-empty" : "sr-only"}>
        {empty ? words.searchEmpty : ""}
      </p>
    </div>
  );
}
