import { firstVisitHeld } from "@academorix/domain";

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
