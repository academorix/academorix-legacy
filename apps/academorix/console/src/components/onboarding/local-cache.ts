import { clearJourneyCaches, type JourneyCache } from "@academorix/api/react";

/*
 * The console's Local Cache for onboarding (spec 045 criterion 2.5): browser storage that
 * survives a tab close and a PWA restart. Drafts here are small (a step's answers), so
 * `localStorage` is enough; there is no import preview in this build (that would need
 * IndexedDB). Blocked storage degrades to the server copy only. Cleared on sign-out (2.6).
 */

export const browserJourneyCache: JourneyCache = {
  get(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      /* storage blocked or full: the server copy still has it */
    }
  },
  remove(key) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      /* nothing to clear */
    }
  },
};

/** The member's scope for cache keys: one academy × one user. */
export const journeyScope = (
  tenantId: string | null | undefined,
  userId: string | null | undefined,
) => (tenantId && userId ? `${tenantId}.${userId}` : null);

/** Sign-out: forget this member's journeys on this browser; the server runs stay intact. */
export function clearConsoleJourneys(
  tenantId: string | null | undefined,
  userId: string | null | undefined,
) {
  const scope = journeyScope(tenantId, userId);
  if (scope) void clearJourneyCaches(browserJourneyCache, scope);
}
