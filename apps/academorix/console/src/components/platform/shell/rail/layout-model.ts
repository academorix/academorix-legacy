import {
  CONSOLE_LAYOUT_UNHIDEABLE,
  CONSOLE_TOPBAR_MAX,
  validateConsoleLayout,
  type ConsoleLayoutRoleDefaults,
  type ConsoleLayoutValue,
} from "@academorix/domain";

import { NAV_SECTIONS, navItemById } from "#components/dashboard/nav";

import { sumCounts, type RailLabel, type RailPage, type RailSection } from "./rail-model";

/*
 * Layout mode's model, pure (R1-24, plan decisions 22 and 29). `applyLayout` takes the rail the person
 * may see (`buildRail`, access already applied) and puts it in their saved order. It only reorders,
 * drops and appends: it never adds a page the person cannot open, a page never leaves its section, and
 * Home, Activity and Data and privacy are never hidden. Unknown ids are ignored; pages and sections the
 * layout does not know keep their default place after the known ones.
 */

export const isUnhideable = (id: string) => CONSOLE_LAYOUT_UNHIDEABLE.includes(id);

/** A layout that says nothing (the person never arranged anything). */
export const isEmptyLayout = (l: ConsoleLayoutValue | null | undefined): boolean =>
  !l ||
  (l.sections.length === 0 &&
    l.hidden.length === 0 &&
    l.topbar.length === 0 &&
    Object.values(l.pages).every((p) => p.length === 0));

/** The stored value as a layout, or null when it is missing or not valid. */
export function readLayout(value: unknown): ConsoleLayoutValue | null {
  return validateConsoleLayout(value) === null ? (value as ConsoleLayoutValue) : null;
}

/** The academy's per-role defaults as stored; anything invalid is "none". */
export function readRoleDefaults(value: unknown): ConsoleLayoutRoleDefaults {
  if (typeof value !== "object" || value === null) return { v: 1, roles: {} };
  const v = value as { v?: unknown; roles?: unknown };
  if (v.v !== 1 || typeof v.roles !== "object" || v.roles === null || Array.isArray(v.roles))
    return { v: 1, roles: {} };
  // A plain map with no prototype, so a role named like an Object member can never be read by mistake.
  const roles: Record<string, ConsoleLayoutValue> = Object.create(null);
  for (const [role, layout] of Object.entries(v.roles)) {
    const l = readLayout(layout);
    if (l) roles[role] = l;
  }
  return { v: 1, roles };
}

/** One role's default: only the role's own entry (Object.hasOwn), never an inherited property. */
export function roleLayout(
  defaults: ConsoleLayoutRoleDefaults | null,
  role: string,
): ConsoleLayoutValue | null {
  return defaults && Object.hasOwn(defaults.roles, role) ? (defaults.roles[role] ?? null) : null;
}

/** The layout in force: the person's own; else their role's default; else none (the nav's own order). */
export function effectiveLayout(
  own: ConsoleLayoutValue | null,
  defaults: ConsoleLayoutRoleDefaults | null,
  role: string | null,
): ConsoleLayoutValue | null {
  if (own && !isEmptyLayout(own)) return own;
  const fallback = role ? roleLayout(defaults, role) : null;
  return fallback && !isEmptyLayout(fallback) ? fallback : null;
}

/** Items in the saved order; those the order does not name keep their place after the named ones. */
export function orderBy<T>(items: readonly T[], idOf: (t: T) => string, saved: readonly string[]) {
  const rank = new Map<string, number>();
  saved.forEach((id, i) => {
    if (!rank.has(id)) rank.set(id, i);
  });
  const known = items
    .filter((i) => rank.has(idOf(i)))
    .sort((a, b) => (rank.get(idOf(a)) ?? 0) - (rank.get(idOf(b)) ?? 0));
  return [...known, ...items.filter((i) => !rank.has(idOf(i)))];
}

function rebuild(section: RailSection, pages: readonly RailPage[]): RailSection {
  const first = pages[0];
  return {
    ...section,
    pages,
    count: sumCounts(pages),
    single: pages.length === 1,
    href: first ? first.href : section.href,
  };
}

/** The rail in the person's layout; `null` layout returns the rail unchanged. */
export function applyLayout(
  rail: readonly RailLabel[],
  layout: ConsoleLayoutValue | null,
): readonly RailLabel[] {
  if (!layout) return rail;
  const hidden = new Set(layout.hidden.filter((id) => !isUnhideable(id)));
  const out: RailLabel[] = [];
  for (const label of rail) {
    const sections: RailSection[] = [];
    for (const s of orderBy(label.sections, (x) => x.id, layout.sections)) {
      const pages = orderBy(s.pages, (p) => p.id, layout.pages[s.id] ?? []).filter(
        (p) => !hidden.has(p.id),
      );
      if (pages.length) sections.push(rebuild(s, pages));
    }
    if (sections.length) out.push({ ...label, sections });
  }
  return out;
}

/** The top bar's places: nav items the person may open, in the saved order, at most six. */
export function topbarPlaces(
  layout: ConsoleLayoutValue | null,
  canOpen: (href: string) => boolean,
): { id: string; href: string }[] {
  const out: { id: string; href: string }[] = [];
  for (const id of layout?.topbar ?? []) {
    const item = navItemById(id);
    if (!item || !canOpen(item.href) || out.some((o) => o.id === id)) continue;
    out.push({ id, href: item.href });
    if (out.length === CONSOLE_TOPBAR_MAX) break;
  }
  return out;
}

// --- the Arrange screen --------------------------------------------------------------------

/** One row of the Arrange screen: a page, with whether it shows. */
export interface ArrangePage {
  id: string;
  shown: boolean;
  /** Home, Activity and Data and privacy: the switch is off-limits. */
  locked: boolean;
}

export interface ArrangeSection {
  id: string;
  /** The rail label that holds it: a section reorders inside its label only. */
  label: string;
  pages: ArrangePage[];
}

/**
 * What the Arrange screen lists: every section and page the person may open, in the layout's order,
 * with the hidden ones marked (so they can be shown again). Built from the unhidden rail.
 */
export function arrangeRows(
  rail: readonly RailLabel[],
  layout: ConsoleLayoutValue | null,
): ArrangeSection[] {
  const hidden = new Set(layout?.hidden ?? []);
  const sections = applyLayout(rail, layout ? { ...layout, hidden: [] } : null);
  return sections.flatMap((l) =>
    l.sections.map((s) => ({
      id: s.id,
      label: l.id,
      pages: s.pages.map((p) => ({
        id: p.id,
        shown: isUnhideable(p.id) || !hidden.has(p.id),
        locked: isUnhideable(p.id),
      })),
    })),
  );
}

/** The layout a list of rows stands for; `topbar` and `settings` are carried over. */
export function layoutFromRows(
  rows: readonly ArrangeSection[],
  topbar: readonly string[],
  settings: readonly string[] = [],
): ConsoleLayoutValue {
  return {
    v: 1,
    sections: rows.map((r) => r.id),
    pages: Object.fromEntries(rows.map((r) => [r.id, r.pages.map((p) => p.id)])),
    hidden: rows.flatMap((r) => r.pages.filter((p) => !p.shown && !p.locked).map((p) => p.id)),
    topbar: topbar.slice(0, CONSOLE_TOPBAR_MAX),
    settings: [...settings],
  };
}

/** Move a section to the place of another in the same label. Unknown ids or another label change nothing. */
export function moveSection(
  rows: readonly ArrangeSection[],
  id: string,
  overId: string,
): ArrangeSection[] {
  const from = rows.findIndex((r) => r.id === id);
  const to = rows.findIndex((r) => r.id === overId);
  if (from < 0 || to < 0 || from === to || rows[from]?.label !== rows[to]?.label) return [...rows];
  const next = [...rows];
  const [moved] = next.splice(from, 1);
  if (moved) next.splice(to, 0, moved);
  return next;
}

/** Move a page to the place of another page of the same section; any other target changes nothing. */
export function movePage(
  rows: readonly ArrangeSection[],
  id: string,
  overId: string,
): ArrangeSection[] {
  return rows.map((r) => {
    const from = r.pages.findIndex((p) => p.id === id);
    const to = r.pages.findIndex((p) => p.id === overId);
    if (from < 0 || to < 0 || from === to) return r;
    const pages = [...r.pages];
    const [moved] = pages.splice(from, 1);
    if (moved) pages.splice(to, 0, moved);
    return { ...r, pages };
  });
}

/** Show or hide a page; an unhideable page stays shown. */
export function setPageShown(
  rows: readonly ArrangeSection[],
  id: string,
  shown: boolean,
): ArrangeSection[] {
  return rows.map((r) => ({
    ...r,
    pages: r.pages.map((p) => (p.id === id && !p.locked ? { ...p, shown } : p)),
  }));
}

/** Add or remove a top bar place; a seventh is refused (the list comes back unchanged). */
export function toggleTopbar(places: readonly string[], id: string): string[] {
  if (places.includes(id)) return places.filter((p) => p !== id);
  if (!navItemById(id) || places.length >= CONSOLE_TOPBAR_MAX) return [...places];
  return [...places, id];
}

/** Move a top bar place to another's place. */
export function moveTopbar(places: readonly string[], id: string, overId: string): string[] {
  const from = places.indexOf(id);
  const to = places.indexOf(overId);
  if (from < 0 || to < 0 || from === to) return [...places];
  const next = [...places];
  next.splice(from, 1);
  next.splice(to, 0, id);
  return next;
}

/** Whether a page id belongs to a rail section (the places the top bar may offer). */
export const railPageIds = (): string[] => NAV_SECTIONS.flatMap((s) => s.pages.map((p) => p.id));
