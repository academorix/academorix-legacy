/*
 * Pinned pages (console revamp R1-04, plan section 5): the user-scope setting `appearance.pinned`
 * lists the console pages a person pinned to the rail, in their order, so pins follow them across
 * browsers and devices. Each entry is a navigation item id from the console's nav model (`nav.ts`),
 * never a free address or free text; the console drops an id it no longer knows.
 */

export interface PinnedPagesValue {
  v: 1;
  ids: string[];
}

export const PINNED_PAGES_MAX = 12;

export const EMPTY_PINNED_PAGES: PinnedPagesValue = { v: 1, ids: [] };

const NAV_ID = /^[a-z0-9][a-z0-9._:-]{0,79}$/;

/** Shape check for `appearance.pinned` (the server validator and the console share it). */
export function validatePinnedPages(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return "must be an object";
  const v = value as { v?: unknown; ids?: unknown };
  if (v.v !== 1) return "must have v: 1";
  if (!Array.isArray(v.ids)) return "must have an ids list";
  if (v.ids.length > PINNED_PAGES_MAX) return "has too many entries";
  const seen = new Set<string>();
  for (const id of v.ids) {
    if (typeof id !== "string" || !NAV_ID.test(id)) return "has an invalid id";
    if (seen.has(id)) return "has a repeated id";
    seen.add(id);
  }
  return null;
}
