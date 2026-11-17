"use client";

/**
 * The changelog's kind filters (All, New, Improved, Fixed, each with its count). They hide the
 * releases of other kinds on the page already drawn (`data-rs-hidden`); without JavaScript every
 * release shows.
 */
import { useEffect, useState } from "react";

import type { ChangeType } from "@/lib/marketing/content";

type Kind = "all" | ChangeType;
const KINDS: readonly ChangeType[] = ["new", "improved", "fixed"];

export function ChangelogFilters({
  counts,
  words,
}: {
  counts: Record<ChangeType, number>;
  words: { all: string; filters: string; kinds: Record<ChangeType, string> };
}) {
  const [kind, setKind] = useState<Kind>("all");

  useEffect(() => {
    for (const el of document.querySelectorAll<HTMLElement>("[data-rs-change]"))
      el.toggleAttribute("data-rs-hidden", kind !== "all" && el.dataset.rsChange !== kind);
  }, [kind]);

  return (
    <div aria-label={words.filters} className="rs-chips" role="group">
      {(["all", ...KINDS.filter((k) => counts[k] > 0)] as Kind[]).map((k) => (
        <button
          key={k}
          aria-pressed={kind === k}
          className="ld-chip"
          type="button"
          onClick={() => setKind(k)}
        >
          {k === "all" ? words.all : words.kinds[k]}
          {k === "all" ? null : <small>{counts[k]}</small>}
        </button>
      ))}
    </div>
  );
}
