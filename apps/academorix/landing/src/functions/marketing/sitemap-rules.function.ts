/**
 * Which addresses the sitemap may list (Search Console coverage, ACA-2874 item 6). Dependency-free
 * (relative imports only), so `scripts/sitemap.test.mjs` and `scripts/noindex.test.mjs` load this
 * file directly and `app/sitemap.ts` reads the same rules.
 *
 * Search Console reads a sitemap entry as a promise: "this address is a page, index it". Three kinds
 * of entry break it, and none of them may be listed:
 *
 *   - an address that redirects (a moved or withdrawn page): Search Console files it under "Page
 *     with redirect" and, when the old document is still in the dataset, keeps asking for it. The
 *     redirect itself is declared in `next.config.mjs`; `MOVED_PATHS` / `MOVED_TREES` below name the
 *     same addresses, and `scripts/sitemap.test.mjs` fails when the two differ;
 *   - a token address (a family invite, a pay link, a share link, a document to sign, a sign-in
 *     link, a certificate number): a credential, never a page. They are `noindex` and send no
 *     Referer (next.config.mjs `headers()`), and a sitemap would publish them;
 *   - a team-only page (`/internal/...`) or a route handler (`/api/...`).
 *
 * Paths here are English and unprefixed (`/pricing`); `isListablePath` also accepts a path that
 * carries a language prefix, and decides by the part after it.
 */

import { LOCALES } from "../i18n/locale.function";

/** Paths of the token pages and their families: a credential is in the address. Never listed. */
export const TOKEN_ROUTES = [
  "/c",
  "/check",
  "/pay",
  "/join",
  "/s",
  "/documents/sign",
  "/auth/magic",
  // ACA-2952 u5: the live score link (`/live#token=…`, and an older `/live/<token>` that redirects).
  "/live",
] as const;

/** Team-only pages and route handlers: no marketing page, never listed. */
export const PRIVATE_ROUTES = ["/internal", "/api"] as const;

/**
 * Pages that answer with a redirect (next.config.mjs `redirects()`, or a route that redirects
 * itself): the address is a moved page, not a page. English path, no language prefix.
 */
export const MOVED_PATHS = [
  "/app",
  "/families",
  "/features",
  "/platform",
  "/start",
  "/product/money",
  "/product/families",
  "/product/safety",
  "/product/ai",
  "/solutions/parents",
  "/solutions/academy-groups",
  "/solutions/sports-authorities",
  "/pricing/add-ons/operations",
  "/integrations/intercom",
  "/sports/other",
  "/resources/blog/parent-communication-without-the-message-storm",
  "/resources/guides/parent-communication-playbook",
] as const;

/**
 * Addresses whose whole tree redirects (`/<tree>/:path*`, the tree itself included): the withdrawn
 * case studies and webinars (to `/resources`), the help articles (to the Help Centre) and the old
 * status hub (to the status page).
 */
export const MOVED_TREES = [
  "/resources/case-studies",
  "/resources/webinars",
  "/resources/help",
  "/resources/status",
] as const;

const LANGUAGE_PREFIX = new RegExp(`^/(${LOCALES.join("|")})(?=/|$)`);

/** `/ar/pricing` and `/hi/pricing` to `/pricing`: the language prefix of a path, taken off. */
function withoutLanguage(path: string): string {
  const clean = path.split(/[?#]/)[0] || "/";
  const m = LANGUAGE_PREFIX.exec(clean);
  return (m ? clean.slice(m[0].length) : clean) || "/";
}

const under = (path: string, root: string): boolean => path === root || path.startsWith(`${root}/`);

/** True for a token page or a family of them (`/pay/<token>`, `/check/<number>`, `/auth/magic`). */
export function isTokenPath(path: string): boolean {
  const p = withoutLanguage(path);
  return TOKEN_ROUTES.some((root) => under(p, root));
}

/** True for a team-only page or a route handler. */
export function isPrivatePath(path: string): boolean {
  const p = withoutLanguage(path);
  return PRIVATE_ROUTES.some((root) => under(p, root));
}

/** True for an address that redirects (a moved page, a withdrawn tree). */
export function isMovedPath(path: string): boolean {
  const p = withoutLanguage(path);
  return MOVED_PATHS.some((moved) => moved === p) || MOVED_TREES.some((root) => under(p, root));
}

/**
 * True when the sitemap may list `path`: not a token page, not a team-only page, not an address
 * that redirects. A page can still be left out for its own reasons (`noindex`, hidden in the site
 * settings, a hub that is a shelf): this is the part that holds whatever the dataset says.
 */
export function isListablePath(path: string): boolean {
  return !isTokenPath(path) && !isPrivatePath(path) && !isMovedPath(path);
}
