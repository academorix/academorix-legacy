import { firstVisitHeld, type SeenRecord } from "@academorix/domain";

// Relative, not `@/`: the console's node tests resolve plain paths only.
import { currentNavItem, groupOf } from "../components/dashboard/nav";

import type { ConsoleSurface } from "./model";

/** A path's console section: its top-level nav entry (a group, or a link of its own). */
export const consoleSectionOf = (pathname: string): ConsoleSurface | null => {
  const item = currentNavItem(pathname);
  return item ? ((groupOf(item.id) ?? item.id) as ConsoleSurface) : null;
};

/** The dashboard's section: its first-visit story waits out a brand-new account's first day. */
export const CONSOLE_HOME_SURFACE: ConsoleSurface = "overview";

/**
 * ACA-2229: whether the first-visit story for `surface` waits, because this is a brand-new
 * account's first dashboard (the onboarding has it). `accountCreatedAt` is the server's
 * `Me.user.createdAt`; the rule itself is `firstVisitHeld` in `@academorix/domain`.
 */
export const consoleFirstVisitHeld = (
  surface: ConsoleSurface,
  accountCreatedAt: string | null | undefined,
  now: number,
): boolean => firstVisitHeld({ surface, home: CONSOLE_HOME_SURFACE, accountCreatedAt, now });

/**
 * ACA-2646: a first-visit story counts as seen the moment it opens. The opening writes this outcome
 * to the member's Seen Record (settings, user scope), so a reload, a closed tab or another device
 * mid-story never opens it on page load again. Finishing it afterwards upgrades the record to
 * `completed` (at one version `completed` beats `skipped`, `mergeSeen` in `@academorix/domain`).
 */
export const FIRST_VISIT_OUTCOME_ON_OPEN: SeenRecord["outcome"] = "skipped";

/**
 * Whether ending a story writes its Seen Record. A version not yet recorded is written. A replay
 * of a recorded version writes nothing (no history or audit noise), except a first-visit story the
 * opening recorded as `skipped` that the member then finished: that completion is written.
 */
export function storyEndWrites(args: {
  prior: SeenRecord | undefined;
  version: number;
  firstVisit: boolean;
  completed: boolean;
}): boolean {
  const { prior, version, firstVisit, completed } = args;
  if ((prior?.version ?? 0) < version) return true;
  return (
    firstVisit &&
    completed &&
    prior?.version === version &&
    prior.outcome === FIRST_VISIT_OUTCOME_ON_OPEN
  );
}
