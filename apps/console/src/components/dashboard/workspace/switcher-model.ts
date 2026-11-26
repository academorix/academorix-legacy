import type { Season } from "@academorix/domain";
import { academyToday } from "../datetime.ts";

/*
 * The two-column switcher's rules (R1-04, board ShellMenus), pure so a test can read them:
 * search shows above seven places; a past season opens read only; the season line under the
 * academy name joins the active branch and season. Level words arrive from the caller
 * (`useScopeLabel`); nothing here names a level.
 */

/** Search appears above seven places. */
export const SEARCH_ABOVE = 7;
export const showSearch = (count: number): boolean => count > SEARCH_ABOVE;

/** A past season is closed or archived, or ended before today. It opens read only. */
export function isPastSeason(
  season: Pick<Season, "status" | "endsOn">,
  today: string = academyToday(),
): boolean {
  return season.status === "closed" || season.status === "archived" || season.endsOn < today;
}

export interface SeasonRow {
  id: string;
  name: string;
  current: boolean;
  readOnly: boolean;
}

/**
 * The seasons of the academy, newest first. `organizationScopeIds`, when given, keeps only the
 * seasons of those organizations (the chosen branch's own trail); empty or absent keeps all.
 */
export function seasonRows(
  seasons: readonly Season[],
  currentId: string | null,
  options: { organizationScopeIds?: readonly string[]; today?: string } = {},
): SeasonRow[] {
  const orgs = options.organizationScopeIds;
  return seasons
    .filter((s) => !orgs || orgs.length === 0 || orgs.includes(s.organizationScopeId))
    .slice()
    .sort((a, b) => b.startsOn.localeCompare(a.startsOn))
    .map((s) => ({
      id: s.id,
      name: s.name,
      current: s.id === currentId,
      readOnly: isPastSeason(s, options.today),
    }));
}

/** "Downtown · Autumn 2026": the line under the academy name; empty parts are dropped. */
export const scopeLine = (...parts: readonly (string | null | undefined)[]): string =>
  parts.filter((p): p is string => Boolean(p)).join(" · ");

const KEY = "academorix.console.season";

/** The season the person chose to look at on this device (a view choice, never a grant). */
export function readChosenSeason(storage: Pick<Storage, "getItem"> | undefined): string | null {
  try {
    return storage?.getItem(KEY) ?? null;
  } catch {
    return null;
  }
}

export function writeChosenSeason(
  storage: Pick<Storage, "setItem" | "removeItem"> | undefined,
  id: string | null,
): void {
  try {
    if (id) storage?.setItem(KEY, id);
    else storage?.removeItem(KEY);
  } catch {
    /* a blocked store only means the choice is not remembered */
  }
}

/** The chosen season if it still exists, else the academy's active one. */
export function resolveSeasonId(
  seasons: readonly Pick<Season, "id">[],
  chosen: string | null,
  activeId: string | null,
): string | null {
  return chosen && seasons.some((s) => s.id === chosen) ? chosen : activeId;
}
