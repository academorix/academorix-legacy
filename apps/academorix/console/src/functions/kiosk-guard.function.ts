/*
 * Keeping the check-in station a station (review H2). While it is open, the only places the page
 * may navigate to are itself and the sign-in / signed-out pages; every other route is the
 * console, which a family walking up to the screen must never reach. The station leaves on its
 * own terms (a PIN-checked exit, a sign-out) by saying so first.
 */
import { isKioskPath, KIOSK_PATH } from "./desktop-env.function";
import {
  clearStationSignOutNote,
  hasStationSignOutNote,
  isStationOpenFor,
  openStationOwner,
  ownerUserId,
  pinStorageKey as pinOwnerKey,
} from "./kiosk-lock.function";

const AUTH_PATHS = /^\/(sign-in|signed-out)(\/|$)/;

/** May the station navigate to `nextPathname`? `leaving` is set by the station's own exit paths. */
export function kioskNavigationAllowed(nextPathname: string, leaving: boolean): boolean {
  return leaving || isKioskPath(nextPathname) || AUTH_PATHS.test(nextPathname);
}

/**
 * Where the error page's way out goes. Out of the station it is the station's own lock screen
 * (a full page load, so the station opens locked); anywhere else it is the console's home.
 */
export function routeErrorEscape(pathname: string): { to: string; station: boolean } {
  return isKioskPath(pathname) ? { to: KIOSK_PATH, station: true } : { to: "/", station: false };
}

/**
 * Where the console's route gate sends a page while a station is open on this device (review N3):
 * every route but the station and the sign-in pages goes to the station; null = let it through.
 */
export function stationRedirect(pathname: string, stationOpen: boolean): string | null {
  return stationOpen && !kioskNavigationAllowed(pathname, false) ? KIOSK_PATH : null;
}

/**
 * The station's module-off refusal waits for the module config: until it is known (or `GRACE_MS`
 * has passed, so a config that never arrives doesn't leave a blank page) nothing is refused (R4).
 */
export const GRACE_MS = 3000;
export const refusalReady = (configKnown: boolean, graceElapsed: boolean): boolean =>
  configKnown || graceElapsed;

/** A station is open on this device for `owner` (the signed-in member + academy); false when storage is blocked. */
export function deviceStationOpenFor(owner: string | null): boolean {
  if (!owner) return false;
  try {
    return isStationOpenFor(window.localStorage, owner);
  } catch {
    return false;
  }
}

/** Whoever the device's "station open" flag names, or null (no flag, or storage blocked). */
export function deviceStationOwner(): string | null {
  try {
    return openStationOwner(window.localStorage);
  } catch {
    return null;
  }
}

/**
 * Whether the page must be held at the station, given the flag's owner and who is signed in. With a
 * member loaded both the member and the academy must match; where no member is loaded (sign-up,
 * invite, custom-host) the session's user id is matched against the owner's (review S5).
 */
export function heldFor(
  owner: string | null,
  who: { me: { userId: string; tenantId: string } | null; sessionUserId: string | null },
): boolean {
  if (!owner) return false;
  if (who.me) return pinOwnerKey(who.me.userId, who.me.tenantId) === owner;
  return who.sessionUserId !== null && ownerUserId(owner) === who.sessionUserId;
}

/** The sign-in page follows a station sign-out: no automatic sign-in until someone signs in by hand. */
export function deviceStationSignOutNote(): boolean {
  try {
    return hasStationSignOutNote(window.localStorage);
  } catch {
    return false;
  }
}

export function clearDeviceStationSignOutNote(): void {
  try {
    clearStationSignOutNote(window.localStorage);
  } catch {
    // Storage blocked: nothing was set either.
  }
}
