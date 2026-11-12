/*
 * Keeping the check-in station a station (review H2). While it is open, the only places the page
 * may navigate to are itself and the sign-in / signed-out pages; every other route is the
 * console, which a family walking up to the screen must never reach. The station leaves on its
 * own terms (a PIN-checked exit, a sign-out) by saying so first.
 */
import { isKioskPath, KIOSK_PATH } from "./desktop";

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
