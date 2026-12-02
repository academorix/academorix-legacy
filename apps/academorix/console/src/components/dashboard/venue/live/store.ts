/*
 * Per-viewer conveniences of the live Venue page (the last venue, the last view, the 3D quality): the
 * browser's own storage, wrapped so a blocked or empty store never breaks the page (it just starts from the
 * defaults). The keys carry the signed-in person and the academy, so two people on one browser never share a
 * choice (G7); with nobody known yet they fall back to the plain key.
 */

export const LAST_VENUE_KEY = "academorix.venue.last";
export const VIEW_KEY = "academorix.venue.view";
export const QUALITY_KEY = "academorix.venue.quality";

/** The key for one person in one academy; the plain key while either is not known. */
export function scopedKey(
  base: string,
  tenantId: string | null | undefined,
  userId: string | null | undefined,
): string {
  return tenantId && userId ? `${base}.${tenantId}.${userId}` : base;
}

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
