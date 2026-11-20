import type { SearchHit } from "@academorix/api";

import { recordHref } from "../records/record-links";

/*
 * What a found record is, shared by ⌘K and the results page: where it opens, and the order the
 * kinds are listed in. The server answers only what the role may already see.
 */

/** The address a hit opens, or null for a kind the console has no page for. */
export function hitHref(h: SearchHit): string | null {
  switch (h.kind) {
    case "athlete":
      return `/people/athletes/${h.id}`;
    case "guardian":
      return `/people/athletes/${h.athleteId}?tab=guardians`;
    case "document":
      return `/people/athletes/${h.athleteId}?tab=documents`;
    case "team":
      return `/teams/rosters?team=${h.id}`;
    case "staff":
      return `/people/staff/${h.id}`;
    case "invoice":
      return `/finance/invoices?q=${encodeURIComponent(h.title)}`;
    case "order":
      return `/commerce/orders/${h.id}`;
    case "session":
      return recordHref("session", h.id);
    case "lead":
      return `/enrollment/leads/${encodeURIComponent(h.id)}`;
    default:
      return null;
  }
}

/** The kinds in the order a result list shows them. */
export const KIND_ORDER = [
  "athlete",
  "guardian",
  "staff",
  "team",
  "lead",
  "document",
  "invoice",
  "order",
  "session",
] as const;

export type HitKind = (typeof KIND_ORDER)[number];

/** Group hits by kind in `KIND_ORDER`; unknown kinds go last; server order is kept in a group. */
export function groupHits<T extends { kind: string }>(
  hits: readonly T[],
): { kind: string; hits: T[] }[] {
  const rank = (k: string) => {
    const i = (KIND_ORDER as readonly string[]).indexOf(k);
    return i < 0 ? KIND_ORDER.length : i;
  };
  const buckets = new Map<string, T[]>();
  for (const h of hits) buckets.set(h.kind, [...(buckets.get(h.kind) ?? []), h]);
  return [...buckets.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]))
    .map(([kind, list]) => ({ kind, hits: list }));
}

/** The address of the results page ("See all"). Carries the words typed and an optional kind, nothing else. */
export function searchHref(q: string, kind?: string | null): string {
  const p = new URLSearchParams();
  if (q.trim()) p.set("q", q.trim());
  if (kind) p.set("kind", kind);
  const s = p.toString();
  return s ? `/search?${s}` : "/search";
}
