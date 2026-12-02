import { VENUE_PREFIX } from "../constants/product.constant.ts";

/*
 * What Venue's own Worker (`src/worker/index.ts`) does with an address (ADR 0079 decision 2), pure so the rules are
 * tested without a Worker. The console Worker forwards `/venue` and `/venue/*` here through a service binding; this
 * Worker serves the build under that prefix and nothing else: a file when the build has it, the page shell for any
 * other address without a file extension (the router takes it from there), a 404 for a missing file.
 */

/** Where the build's page shell sits in the assets: Vite `base` is `/venue/`, so `dist/venue/index.html`. */
export const PAGE_PATH = `${VENUE_PREFIX}/index.html`;

/** Hashed build files (`/venue/assets/<name>-<hash>.js`): their name changes with their content. */
const HASHED_PREFIX = `${VENUE_PREFIX}/assets/`;

/** `Cache-Control` of a hashed build file: a year, never revalidated (the name is the version). */
export const IMMUTABLE_CACHE = "public, max-age=31536000, immutable";

/** `Cache-Control` of everything else (the page shell, icons): kept, but checked on every visit. */
export const REVALIDATE_CACHE = "no-cache";

/** Whether `pathname` is Venue's: `/venue` or `/venue/…`, never `/venues` or `/venue-bench`. */
export function ownsPathname(pathname: string): boolean {
  return pathname === VENUE_PREFIX || pathname.startsWith(`${VENUE_PREFIX}/`);
}

/** Whether the last segment of `pathname` names a file (it has an extension): a miss there is a 404, never the page. */
export function namesFile(pathname: string): boolean {
  const last = pathname.slice(pathname.lastIndexOf("/") + 1);
  return /\.[A-Za-z0-9]{1,12}$/.test(last);
}

/** The `Cache-Control` of an answer for `pathname`. */
export function cacheControlFor(pathname: string): string {
  return pathname.startsWith(HASHED_PREFIX) ? IMMUTABLE_CACHE : REVALIDATE_CACHE;
}

/** How the Worker answers a request, before it asks the assets. */
export type WorkerPlan =
  | { readonly kind: "refuse"; readonly status: 404 | 405 }
  | { readonly kind: "serve"; readonly pathname: string; readonly fallback: boolean };

/**
 * The plan for a request: anything outside Venue's prefix is a 404 (the console should never forward it), anything but
 * GET and HEAD a 405, and otherwise the asset at that path, with the page shell as the fallback for an address that
 * names no file.
 */
export function planFor(method: string, pathname: string): WorkerPlan {
  if (!ownsPathname(pathname)) return { kind: "refuse", status: 404 };
  if (method !== "GET" && method !== "HEAD") return { kind: "refuse", status: 405 };
  return { kind: "serve", pathname, fallback: !namesFile(pathname) };
}
