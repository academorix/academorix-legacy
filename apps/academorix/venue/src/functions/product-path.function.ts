import {
  NEXT_QUERY_KEYS,
  NEXT_QUERY_VALUE,
  SIGN_IN_PATH,
  VENUE_PREFIX,
} from "../constants/product.constant.ts";

/*
 * The addresses of a product app on the academy host (ADR 0079), pure so the rules are tested without a page.
 * Venue owns `/venue` and everything under it; anything else is the console's, and reaching it is a full-document
 * load (never a client-side navigation: the console is another build).
 */

/** Whether `path` (a pathname, maybe with a query) is Venue's: `/venue` or `/venue/…`, never `/venues`. */
export function ownsPath(path: string): boolean {
  const pathname = path.split(/[?#]/, 1)[0] ?? "";
  return pathname === VENUE_PREFIX || pathname.startsWith(`${VENUE_PREFIX}/`);
}

/** Venue's route path for one of its real addresses (`/venue/wall` becomes `/wall`; `/venue` becomes `/`). */
export function routePathOf(path: string): string {
  if (!ownsPath(path)) return path;
  const rest = path.slice(VENUE_PREFIX.length);
  return rest === "" || rest.startsWith("?") || rest.startsWith("#") ? `/${rest}` : rest;
}

/**
 * The `next` a sign-in carries back: the page's own path under Venue's prefix, plus only the bounded query keys
 * the console accepts (`tab`, `page`, `section`, `view`, each a short slug). Anything else lands on the prefix's
 * root, so a link can never smuggle a path or a free-text query through the sign-in.
 */
export function nextFor(pathname: string, search: string): string {
  if (!ownsPath(pathname) || /[\\\s]/.test(pathname) || pathname.startsWith("//"))
    return VENUE_PREFIX;
  const params = new URLSearchParams(search);
  const kept = new URLSearchParams();
  for (const key of NEXT_QUERY_KEYS) {
    const value = params.get(key);
    if (value !== null && NEXT_QUERY_VALUE.test(value)) kept.set(key, value);
  }
  const query = kept.toString();
  return query ? `${pathname}?${query}` : pathname;
}

/** Where a signed-out visitor goes: the console's sign-in, keeping the way back. */
export function signInUrl(pathname: string, search: string): string {
  return `${SIGN_IN_PATH}?next=${encodeURIComponent(nextFor(pathname, search))}`;
}

/**
 * Follows a link a component handed to the router bridge: Venue's own addresses navigate inside the app (`go`
 * takes the route path), and anything else is the console's, a full-document load (`assign`), never a client-side
 * navigation: the console is another build.
 */
export function openPath(
  href: string,
  go: (routePath: string) => void,
  assign: (href: string) => void = (h) => window.location.assign(h),
): void {
  if (ownsPath(href)) go(routePathOf(href));
  else assign(href);
}
