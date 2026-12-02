/*
 * Venue's place on the academy host (ADR 0079): the path prefix it owns on every console host, and the names of
 * the places a person can leave to. One list in code; the console Worker's forward, its guards and its links read
 * the same prefix from the console's own list of product apps (`PRODUCT_APPS`, R4).
 */

/** The path prefix Venue owns, matched exactly: `/venue` and `/venue/…`, never `/venues` or `/venue-bench`. */
export const VENUE_PREFIX = "/venue";

/** The console's sign-in, the only place a signed-out visitor is sent (ADR 0079 decision 4). */
export const SIGN_IN_PATH = "/sign-in";

/** The console's home: the way back from the rail head (a full-document load). */
export const CONSOLE_HOME_PATH = "/";

/** The query keys a sign-in `next` may carry back (the console's bounded list, ADR 0079 amendment point 3). */
export const NEXT_QUERY_KEYS = ["tab", "page", "section", "view"] as const;

/** How a value of one of those keys looks: a short slug, never free text. */
export const NEXT_QUERY_VALUE = /^[\w-]{1,64}$/;

/** Whether the rail is open (a per-browser convenience, not a setting); folded unless the person opened it. */
export const RAIL_OPEN_KEY = "academorix.venue.rail.open";
