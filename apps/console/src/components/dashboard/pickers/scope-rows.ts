import { matchesQuery, type PickerOption } from "./types.ts";

/*
 * The header scope switcher's rows (pure, tested). The tenancy provider hands over the caller's
 * granted scopes; this puts them in the order a person scans:
 *   "All …" first and ungrouped, then one group per level from the top of the tree down
 *   (organisation, region, branch …), each group A-Z, every row carrying its parent trail so
 *   two branches with the same name stay apart. Level words are the tenant's own (`levelLabel`),
 *   never hard-coded here.
 */

export interface ScopeSwitcherOption {
  id: string | null;
  label: string;
  level: string | null;
  levelLabel: string | null;
  path: string | null;
  context: string | null;
}

const depthOf = (path: string | null) => (path ? path.split(".").length : 0);

export function scopeSwitcherRows(
  options: readonly ScopeSwitcherOption[],
  locale?: string,
): PickerOption[] {
  const all = options.filter((o) => o.id === null);
  const nodes = options
    .filter((o) => o.id !== null)
    .sort(
      (a, b) =>
        depthOf(a.path) - depthOf(b.path) ||
        (a.levelLabel ?? "").localeCompare(b.levelLabel ?? "", locale) ||
        a.label.localeCompare(b.label, locale, { numeric: true, sensitivity: "base" }),
    );
  return [...all, ...nodes].map((o) => ({
    id: o.id ?? "all",
    label: o.label,
    group: o.levelLabel ?? undefined,
    description: o.context ?? undefined,
    textValue: `${o.label} ${o.levelLabel ?? ""} ${o.context ?? ""}`,
  }));
}

/** What the open list shows for a typed query (same matcher as every picker). */
export function filterScopeRows(rows: readonly PickerOption[], query: string): PickerOption[] {
  return rows.filter((r) => matchesQuery(r, query));
}
