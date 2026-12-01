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
} from "#components/dashboard/nav";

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

export const sumCounts = (pages: readonly RailPage[]): RailCount | null => {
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

/** One line of the New menu: a fixed nav entry, or a create action the open page declares. */
export interface NewEntry {
  /** Unique in the menu: the nav id, or `<nav id>:<action id>` for a declared action. */
  key: string;
  /** The nav item it belongs to (the pictogram and the fallback label come from it). */
  navId: string;
  /** Set for a fixed entry. */
  row?: NewRow;
  /** Set for a declared action: its id, so the menu can find and run it. */
  actionId?: string;
}

/**
 * The New menu once pages declare their actions (R1-11): a page that declares create actions
 * (`creates` = its nav id) replaces its fixed entry with them, in place; every other fixed entry
 * stays as it was; a declared action whose page has no fixed entry goes last.
 */
export function mergeNewEntries(
  rows: readonly NewRow[],
  declared: readonly { id: string; creates: string }[],
): NewEntry[] {
  const byNav = (nav: string) => declared.filter((d) => d.creates === nav);
  const fromAction = (d: { id: string; creates: string }): NewEntry => ({
    key: `${d.creates}:${d.id}`,
    navId: d.creates,
    actionId: d.id,
  });
  const placed = rows.flatMap((r): NewEntry[] => {
    const own = byNav(r.id);
    return own.length ? own.map(fromAction) : [{ key: r.id, navId: r.id, row: r }];
  });
  const known = new Set(rows.map((r) => r.id));
  return [...placed, ...declared.filter((d) => !known.has(d.creates)).map(fromAction)];
}

// --- the three styles, one model -------------------------------------------------------------------

/** The rail styles (plan decisions 16, 17); `appearance.navigation` stores one of them. */
export const RAIL_STYLES = ["grouped", "two-level", "workspace"] as const;
export type RailStyle = (typeof RAIL_STYLES)[number];
export const DEFAULT_RAIL_STYLE: RailStyle = "grouped";

/** Read the stored style; anything unknown is the default. */
export const readRailStyle = (value: unknown): RailStyle =>
  RAIL_STYLES.find((s) => s === value) ?? DEFAULT_RAIL_STYLE;

/** Every section the person sees, in nav order, across the labels. */
export const railSections = (labels: readonly RailLabel[]): RailSection[] =>
  labels.flatMap((l) => l.sections);

export interface RailGroup {
  id: string;
  /** The heading; null when the style shows no labels. */
  label: string | null;
  sections: readonly RailSection[];
}

/**
 * What a style draws from the one model: Grouped keeps the three labels; Two-level and Workspace
 * draw the same sections without labels. No style adds, drops or reorders a section or a page.
 */
export function layoutRail(style: RailStyle, labels: readonly RailLabel[]): readonly RailGroup[] {
  if (style === "grouped")
    return labels.map((l) => ({ id: l.id, label: l.label, sections: l.sections }));
  return [{ id: "all", label: null, sections: railSections(labels) }];
}

/**
 * The section that Two-level shows in its panel: the one the person chose in the strip, else the one
 * holding the current page, else the first. A chosen section that is gone (access changed) is ignored.
 */
export function panelSection(
  sections: readonly RailSection[],
  chosen: string | null,
  position: { sectionId: string } | null,
): RailSection | null {
  const by = (id: string | null | undefined) => sections.find((s) => s.id === id) ?? null;
  return by(chosen) ?? by(position?.sectionId) ?? sections[0] ?? null;
}

// --- Workspace: reorder, Today ---------------------------------------------------------

/** Move `id` to the place of `overId` (the drop target); unknown ids leave the list unchanged. */
export function movePin(ids: readonly string[], id: string, overId: string): string[] {
  const from = ids.indexOf(id);
  const to = ids.indexOf(overId);
  if (from < 0 || to < 0 || from === to) return [...ids];
  const next = [...ids];
  next.splice(from, 1);
  next.splice(to, 0, id);
  return next;
}

export interface TodayEvent {
  startsAt: string;
  endsAt: string;
  status?: string;
}

/** Sessions on now (started, not ended, not cancelled) and the start of the next one today. */
export function onNowSessions(
  events: readonly TodayEvent[],
  now: number,
): { live: number; nextAt: string | null } {
  let live = 0;
  let nextAt: string | null = null;
  for (const e of events) {
    if (e.status === "cancelled") continue;
    const start = Date.parse(e.startsAt);
    const end = Date.parse(e.endsAt);
    if (Number.isNaN(start) || Number.isNaN(end)) continue;
    if (start <= now && now < end) live += 1;
    else if (start > now && (nextAt === null || start < Date.parse(nextAt))) nextAt = e.startsAt;
  }
  return { live, nextAt };
}
