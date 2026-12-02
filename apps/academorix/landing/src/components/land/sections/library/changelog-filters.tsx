"use client";

/**
 * The changelog's kind filters (All, New, Improved, Fixed, each with its count). They hide the
 * releases of other kinds on the page already drawn (`data-rs-hidden`); without JavaScript every
 * release shows.
 */
import { Tag, TagGroup } from "@heroui/react";
import { useEffect, useState } from "react";

import type { ChangeType } from "@/src/constants/marketing/content";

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

  const kinds = ["all", ...KINDS.filter((k) => counts[k] > 0)] as Kind[];
  return (
    <TagGroup
      aria-label={words.filters}
      disallowEmptySelection
      selectedKeys={new Set([kind])}
      selectionMode="single"
      size="lg"
      onSelectionChange={(keys) => {
        const k = keys === "all" ? null : [...keys][0];
        if (k !== null && k !== undefined && (kinds as readonly unknown[]).includes(k)) {
          setKind(k as Kind);
        }
      }}
    >
      <TagGroup.List className="rs-chips">
        {kinds.map((k) => (
          <Tag key={k} id={k} textValue={k === "all" ? words.all : words.kinds[k]}>
            {k === "all" ? words.all : words.kinds[k]}
            {k === "all" ? null : <small className="opacity-70">{counts[k]}</small>}
          </Tag>
        ))}
      </TagGroup.List>
    </TagGroup>
  );
}
