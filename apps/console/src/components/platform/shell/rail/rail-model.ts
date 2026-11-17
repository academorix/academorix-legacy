import { PINNED_PAGES_MAX } from "@academorix/domain";

import {
  NAV_ITEMS,
  NAV_SECTIONS,
  RAIL_LABELS,
  currentNavItem,
  navItemById,
  railPageOf,
  sectionOf,
  type NavItem,
  type NavSection,
  type RailLabelId,
} from "../../../dashboard/nav";

/*
 * The rail's model, pure (no React, no router): nav sections become the rows the Grouped rail draws,
 * with the counts, the pinned pages and the "where am I" answer. `grouped-rail.tsx` only draws it.
 * Module flags and roles decide through `canOpen`: a page that cannot be opened is absent, and a
 * section (or label) with no page left is hidden.
 */

/** What a count means; the words go into the accessible name ("Enrolment, 7 waiting"). */
export type CountWord = "waiting" | "overdue" | "unread";
/** The two looks of R1-22: `for-you` is filled, `overdue` is an outline. */
export type CountLook = "for-you" | "overdue";

export interface RailCount {
  value: number;
  word: CountWord;
  look: CountLook;
}

/** The data the console already loads, keyed by the rail page it counts for. */
export type RailCountValues = Readonly<
  Partial<Record<"registrations" | "invoices" | "messages", number>>
>;

const COUNT_SOURCES: Readonly<
  Record<string, { key: keyof RailCountValues; word: CountWord; look: CountLook }>
> = {
  registrations: { key: "registrations", word: "waiting", look: "for-you" },
  invoices: { key: "invoices", word: "overdue", look: "overdue" },
  messages: { key: "messages", word: "unread", look: "for-you" },
};

/** The count of one page (a zero or missing value draws nothing). */
export function pageCount(pageId: string, values: RailCountValues): RailCount | null {
  const src = COUNT_SOURCES[pageId];
  const value = src ? values[src.key] : undefined;
  return src && value && value > 0 ? { value, word: src.word, look: src.look } : null;
}

/** The text of a count chip: 99+ past two digits. */
export const countText = (value: number) => (value > 99 ? "99+" : String(value));

export interface RailPage {
  /** The hub item's id. */
  id: string;
  href: string;
  /** Item ids the page answers for: itself and its tabs the person may open. */
  itemIds: readonly string[];
  count: RailCount | null;
}

export interface RailSection {
  id: string;
  pictogram: NavSection["pictogram"];
  pages: readonly RailPage[];
  /** Sum of its pages' counts, or null. */
  count: RailCount | null;
  /** One page only: the section row is the page's link, no children. */
  single: boolean;
  /** Where the section row goes when it is a single page; else the first page. */
  href: string;
}

export interface RailLabel {
  id: RailLabelId;
  label: string;
  sections: readonly RailSection[];
}

const sumCounts = (pages: readonly RailPage[]): RailCount | null => {
  const counts = pages.flatMap((p) => (p.count ? [p.count] : []));
  const first = counts[0];
  return first
    ? { value: counts.reduce((n, c) => n + c.value, 0), word: first.word, look: first.look }
    : null;
};

/** The labels, sections and pages the person sees, in nav order. */
export function buildRail(opts: {
  canOpen: (href: string) => boolean;
  counts?: RailCountValues;
}): readonly RailLabel[] {
  const counts = opts.counts ?? {};
  const out: RailLabel[] = [];
  for (const label of RAIL_LABELS) {
    const sections: RailSection[] = [];
    for (const s of NAV_SECTIONS) {
      if (s.rail !== label.id) continue;
      const pages: RailPage[] = [];
      for (const p of s.pages) {
        const hub = navItemById(p.id);
        if (!hub || !opts.canOpen(hub.href)) continue;
        const tabs = (p.tabs ?? []).filter((id) => {
          const t = navItemById(id);
          return t !== undefined && opts.canOpen(t.href);
        });
        pages.push({
          id: p.id,
          href: hub.href,
          itemIds: [p.id, ...tabs],
          count: pageCount(p.id, counts),
        });
      }
      const first = pages[0];
      if (!first) continue;
      sections.push({
        id: s.id,
        pictogram: s.pictogram,
        pages,
        count: sumCounts(pages),
        single: pages.length === 1,
        href: first.href,
      });
    }
    if (sections.length) out.push({ id: label.id, label: label.label, sections });
  }
  return out;
}

/** Where the person is: the section and rail page of the current item, and the item itself. */
export function railPosition(
  pathname: string,
  search = "",
): { itemId: string; pageId: string; sectionId: string } | null {
  const item = currentNavItem(pathname, search);
  if (!item) return null;
  const section = sectionOf(item.id);
  const page = railPageOf(item.id);
  return section && page ? { itemId: item.id, pageId: page.id, sectionId: section.id } : null;
}

/** Whether a section (not a page) holds the current page: it is marked while folded or shut. */
export const sectionHolds = (sectionId: string, position: { sectionId: string } | null) =>
  position?.sectionId === sectionId;

// --- pinned pages ------------------------------------------------------------------------------

export interface PinnedRow {
  id: string;
  href: string;
}

/** The stored ids as rows: an id the nav no longer knows, or that this person may not open, is dropped. */
export function pinnedRows(
  ids: readonly string[],
  canOpen: (href: string) => boolean,
): PinnedRow[] {
  const seen = new Set<string>();
  const rows: PinnedRow[] = [];
  for (const id of ids) {
    const item: NavItem | undefined = navItemById(id);
    if (!item || seen.has(id) || !canOpen(item.href)) continue;
    seen.add(id);
    rows.push({ id, href: item.href });
  }
  return rows;
}

/** Read `appearance.pinned` (shape `{ v: 1, ids }`); anything else is "no pins". */
export function readPinned(value: unknown): string[] {
  if (typeof value !== "object" || value === null) return [];
  const v = value as { v?: unknown; ids?: unknown };
  if (v.v !== 1 || !Array.isArray(v.ids)) return [];
  return v.ids.filter(
    (id): id is string => typeof id === "string" && navItemById(id) !== undefined,
  );
}

export const isPinned = (ids: readonly string[], id: string) => ids.includes(id);

/** Room for one more pin (the server allows `PINNED_PAGES_MAX`). */
export const canPinMore = (ids: readonly string[]) => ids.length < PINNED_PAGES_MAX;

/** Pin or unpin: a new pin goes last; a full list is returned unchanged. */
export function togglePin(ids: readonly string[], id: string): string[] {
  if (ids.includes(id)) return ids.filter((x) => x !== id);
  return canPinMore(ids) ? [...ids, id] : [...ids];
}

/** Whether `id` is a destination a person can pin: every nav item is. */
export const isPinnable = (id: string) => NAV_ITEMS.some((i) => i.id === id);

// --- the New menu --------------------------------------------------------------------------------

export interface NewRow {
  id: string;
  href: string;
  /** The nav item the action belongs to (the label key is `nav.create.<id>`). */
  label: string;
}

/** The New menu: every `create` of a nav item the person may open, in nav order. */
export function newMenuRows(canOpen: (href: string) => boolean): NewRow[] {
  return NAV_ITEMS.flatMap((i) =>
    i.create && canOpen(i.href) && canOpen(i.create.href)
      ? [{ id: i.id, href: i.create.href, label: i.create.label }]
      : [],
  );
}
