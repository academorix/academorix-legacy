/*
 * Per-viewer conveniences of the live Venue page (the last venue, the last view): the browser's own storage,
 * wrapped so a blocked or empty store never breaks the page (it just starts from the defaults).
 */

export const LAST_VENUE_KEY = "academorix.venue.last";
export const VIEW_KEY = "academorix.venue.view";

export function readStore(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStore(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage blocked: the choice lasts for this visit */
  }
}
