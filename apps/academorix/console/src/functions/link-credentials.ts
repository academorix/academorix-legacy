import { takeFragmentCredentials, type LinkCredentialKey } from "@academorix/domain";

/*
 * ACA-2952 (CTO 1 Dec): no code, token or secret in a URL path or query, ever. The console's emailed
 * links carry their credential in the FRAGMENT (`/reset-password#token=…`, `/ai/approve?c=<id>#s=…`),
 * which no server, proxy, Page Shield report or `Referer` ever sees. An old link (`?token=…`) is
 * answered by the Worker with one no-store redirect to that form (worker/credential-links.ts).
 *
 * `captureLinkCredentials` runs at boot, in the first import of main.tsx (lib/invite-capture.ts),
 * BEFORE the router, analytics, error reporting or any third-party script reads the address: it takes
 * the credential out of the fragment (or an old query that reached the page anyway), `replaceState`s
 * the address to the bare page and holds the value for that page. After boot, `watchNavigatedCredentials`
 * does the same for an in-app navigation to a credential page (an inbox notice's link), before the
 * page renders.
 *
 * Where it is held: this module's memory, and this TAB's sessionStorage for at most `HOLD_MS`, so the
 * value survives the page's own sign-in round trip (sign-in's `next` names the bare page, never the
 * value). It is dropped once the page has used it. It is never in a URL, `next=`, localStorage or a log.
 * The staff invite is not here: it has its own exchange for an httpOnly cookie (lib/invite-flow.ts).
 */

/** A page that receives a credential, and the keys it receives. Written out (no computed types). */
export interface CredentialPage {
  /** The exact path, or a prefix ending in `/` for every page under it. */
  path: string;
  keys: readonly LinkCredentialKey[];
}

export const CREDENTIAL_PAGES: readonly CredentialPage[] = [
  { path: "/reset-password", keys: ["token"] },
  { path: "/security/wasnt-me", keys: ["token"] },
  { path: "/email/undo", keys: ["token"] },
  // ACA-2998 F22: the Oversight invitation, emailed (`/authority-invite`) or handed off by the
  // Oversight Worker (`/authority-invitation?return=<host>`).
  { path: "/authority-invite", keys: ["token"] },
  { path: "/authority-invitation", keys: ["token"] },
  { path: "/ai/approve", keys: ["s"] },
  { path: "/ai/brief/stop", keys: ["t"] },
  { path: "/connect/", keys: ["code"] },
];

/** How long a held credential survives in this tab (a sign-in round trip), in ms. */
export const HOLD_MS = 30 * 60_000;

const STORE_PREFIX = "academorix.console.link.";

const memory = new Map<string, { values: Record<string, string>; at: number }>();

/**
 * The credential page a path is, or null. Pure. Matched in lower case (ACA-2952 v1), as the router
 * matches routes and the Worker matches old links, so `/Reset-Password#token=…` is taken too.
 */
export function credentialPageOf(pathname: string): CredentialPage | null {
  const clean = (pathname.replace(/\/+$/, "") || "/").toLowerCase();
  for (const page of CREDENTIAL_PAGES) {
    if (page.path.endsWith("/")) {
      if (clean.startsWith(page.path) && clean.length > page.path.length) return page;
    } else if (clean === page.path) return page;
  }
  return null;
}

interface BootWindow {
  location: { pathname: string; search: string; hash: string };
  history: { replaceState(data: unknown, unused: string, url?: string | URL | null): void };
  document?: Document;
}

/**
 * Boot: take a credential page's value out of the address bar and hold it for the page. A no-op on
 * any other page (an OAuth callback's `?code=` is never touched). True when something was taken.
 */
export function captureLinkCredentials(w: BootWindow, now = Date.now()): boolean {
  const page = credentialPageOf(w.location.pathname);
  if (!page) return false;
  const values = takeFragmentCredentials(w, page.keys);
  if (Object.keys(values).length === 0) return false;
  hold(keyOf(w.location.pathname), values, now);
  if (w.document) askNoReferrer(w.document);
  return true;
}

/** A route location, as the router hands it to its subscribers. */
export interface RouterLocation {
  pathname: string;
  search: string;
  hash: string;
  state?: unknown;
}

/** What `watchNavigatedCredentials` needs from the router (react-router's data router has it). */
export interface CredentialRouter {
  subscribe(fn: (state: { location: RouterLocation }) => void): () => void;
  navigate(
    to: { pathname: string; search: string; hash: string },
    opts: { replace: true; state?: unknown },
  ): unknown;
}

/**
 * After boot: an in-app navigation to a credential page (the inbox's "This wasn't me" notice opens
 * `/security/wasnt-me#token=…`, F10) is taken the same way as a link opened from an email. The
 * router has just written the address (history.push runs before its subscribers), so the value is
 * taken out of the address bar and held for the page BEFORE the page renders, then the router's own
 * copy of the address is replaced with the bare page. Subscribed once, in router.tsx.
 */
export function watchNavigatedCredentials(
  router: CredentialRouter,
  w: BootWindow,
  now: () => number = Date.now,
): () => void {
  return router.subscribe(({ location }) => {
    if (!credentialPageOf(location.pathname)) return;
    if (!location.hash && !location.search) return;
    if (!captureLinkCredentials(w, now())) return;
    const bare = {
      pathname: w.location.pathname,
      search: w.location.search,
      hash: w.location.hash,
    };
    // Out of the subscriber's turn: the router finishes this update first.
    queueMicrotask(() => void router.navigate(bare, { replace: true, state: location.state }));
  });
}

/** The value a page's link carried (`key`), held since boot; null when none or out of date. */
export function heldCredential(
  pathname: string,
  key: LinkCredentialKey,
  now = Date.now(),
): string | null {
  const k = keyOf(pathname);
  const mem = memory.get(k);
  if (mem && now - mem.at <= HOLD_MS) return mem.values[key] ?? null;
  try {
    const raw = sessionStorage.getItem(STORE_PREFIX + k);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { values?: Record<string, string>; at?: number };
    if (typeof parsed.at !== "number" || now - parsed.at > HOLD_MS || !parsed.values) {
      sessionStorage.removeItem(STORE_PREFIX + k);
      return null;
    }
    memory.set(k, { values: parsed.values, at: parsed.at });
    return parsed.values[key] ?? null;
  } catch {
    return null;
  }
}

/**
 * The page's query with its held credential put back, for the page's own (pure, tested) parser.
 * Never written to the address or sent anywhere: it is a string the page reads once.
 */
export function credentialSearch(pathname: string, search: string, now = Date.now()): string {
  const page = credentialPageOf(pathname);
  const q = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  if (!page) return q.toString();
  for (const key of page.keys) {
    const v = heldCredential(pathname, key, now);
    if (v && !q.has(key)) q.set(key, v);
  }
  return q.toString();
}

/** Forget a page's credential: used, refused or out of date. */
export function dropCredential(pathname: string): void {
  const k = keyOf(pathname);
  memory.delete(k);
  try {
    sessionStorage.removeItem(STORE_PREFIX + k);
  } catch {
    // storage unavailable: memory is cleared
  }
}

function keyOf(pathname: string): string {
  return (pathname.replace(/\/+$/, "") || "/").toLowerCase();
}

function hold(k: string, values: Record<string, string>, at: number): void {
  memory.set(k, { values, at });
  try {
    sessionStorage.setItem(STORE_PREFIX + k, JSON.stringify({ values, at }));
  } catch {
    // storage unavailable: memory still holds it for this page view
  }
}

/** No page reached from here learns the address (the Worker sends the same header). */
function askNoReferrer(doc: Document): void {
  try {
    let meta = doc.querySelector<HTMLMetaElement>('meta[name="referrer"]');
    if (!meta) {
      meta = doc.createElement("meta");
      meta.name = "referrer";
      doc.head.appendChild(meta);
    }
    meta.content = "no-referrer";
  } catch {
    // no document (tests): the Worker's header still applies
  }
}

/** Test seam: forget everything held in memory. */
export function resetHeldCredentials(): void {
  memory.clear();
}
