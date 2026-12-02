/*
 * The product apps that own a path prefix on every console host (ADR 0079, ui.md 5k), as data, so the console's
 * stubs, its sign-in `next` rule and its guards all read one list. A product app is its own build: the console
 * keeps no route, string or dependency of it, only the entry that opens it, the old addresses that lead to it and a
 * `<prefix>/*` stub, which is a full-document load (never a client-side navigation: the product is another build).
 *
 * Pure (no React, no storage, no window): `scripts/__tests__/product-apps.test.mjs` runs it.
 */

/** One product app on a path of the academy host. A new row needs an amendment to ADR 0079. */
export interface ProductApp {
  /** The product's plain name, as people say it. */
  readonly id: "venue";
  /** One lowercase path segment, matched exactly: `/venue` and `/venue/…`, never `/venues` or `/venue-bench`. */
  readonly prefix: string;
  /**
   * The Worker's service binding on the console Worker (`wrangler.jsonc` `services`, `Env` of `src/worker/index.ts`):
   * the Worker forwards the prefix to it (ADR 0079 decision 2). Upper snake case, one per app.
   */
  readonly binding: "VENUE";
}

export const PRODUCT_APPS: readonly ProductApp[] = [
  { id: "venue", prefix: "/venue", binding: "VENUE" },
];

/** The query keys a sign-in `next` into a product app may carry (ADR 0079 amendment, point 3). */
export const PRODUCT_NEXT_QUERY_KEYS = ["tab", "page", "section", "view"] as const;

/** How a value of one of those keys looks: a short slug, never free text. */
const NEXT_QUERY_VALUE = /^[\w-]{1,64}$/;

/** The path of an address, without its query or fragment. */
const pathOf = (href: string): string => href.split(/[?#]/, 1)[0] ?? "";

/** The product app whose prefix owns `href` (a path, maybe with a query), or null for the console's own. */
export function productAppOf(href: string): ProductApp | null {
  const path = pathOf(href);
  return (
    PRODUCT_APPS.find((app) => path === app.prefix || path.startsWith(`${app.prefix}/`)) ?? null
  );
}

/** Whether `href` is a product app's address: a link to it is a full-document load. */
export const isProductPath = (href: string): boolean => productAppOf(href) !== null;

/**
 * Whether `next` is a sign-in destination inside a product app: a path under a listed prefix (slugs only) plus at
 * most the bounded query keys, each a short slug. Anything else is refused, so a link can never carry a path or a
 * free-text query through the sign-in.
 */
export function isProductNext(next: string): boolean {
  const [path = "", query = null, ...extra] = next.split("?");
  if (extra.length > 0 || !/^(\/[\w-]+)+$/.test(path) || !isProductPath(path)) return false;
  if (query === null) return true;
  const params = new URLSearchParams(query);
  const keys = [...params.keys()];
  return (
    keys.length > 0 &&
    keys.length === new Set(keys).size &&
    keys.every((k) => (PRODUCT_NEXT_QUERY_KEYS as readonly string[]).includes(k)) &&
    [...params.values()].every((v) => NEXT_QUERY_VALUE.test(v)) &&
    query === params.toString()
  );
}

/** A venue id as the console's old editor address carries it: a short slug. */
const VENUE_ID = /^[\w-]{1,64}$/;

/**
 * Where an address the console used to serve now lives in a product app (ADR 0079 decision 4): the developer bench
 * and the editor of one venue. `null` for any other address. The result is a path under the product's prefix, with
 * the query and fragment kept.
 */
export function movedAddress(pathname: string, search = "", hash = ""): string | null {
  const tail = `${search}${hash}`;
  const clean = pathname.replace(/\/+$/, "");
  if (clean === "/academy/facilities/venue-bench") return `/venue/bench${tail}`;
  const edit = /^\/academy\/facilities\/venues\/([^/]+)\/edit$/.exec(clean);
  if (edit?.[1] && VENUE_ID.test(edit[1])) return `/venue/${edit[1]}/edit${tail}`;
  return null;
}

/**
 * Where a stub sends the browser: an old address's new home, or the product address itself (the same URL, which the
 * edge forwards to the product's Worker). `null` when the address is neither, so a stub never sends anyone anywhere
 * it was not asked to.
 */
export function stubTarget(pathname: string, search = "", hash = ""): string | null {
  return (
    movedAddress(pathname, search, hash) ??
    (isProductPath(pathname) ? `${pathname}${search}${hash}` : null)
  );
}

/** How long a stub remembers that it sent the browser to an address, to refuse sending it there again. */
export const STUB_LOOP_MS = 5000;

/**
 * Whether a stub may send the browser to `target` now. A stub's target is the product's address; when nothing forwards
 * that address to the product (a host the product is not wired to, the desktop window) the console answers it again
 * and would send the browser there for ever. `last` is what the previous visit stored (`<time>|<target>`), or null.
 */
export function mayReplace(last: string | null, target: string, now: number): boolean {
  if (!last) return true;
  const at = last.indexOf("|");
  const time = Number(last.slice(0, at));
  return !(
    at > 0 &&
    last.slice(at + 1) === target &&
    Number.isFinite(time) &&
    now - time < STUB_LOOP_MS
  );
}

/** What a stub stores after it sends the browser to `target`. */
export const stubMark = (target: string, now: number): string => `${now}|${target}`;
