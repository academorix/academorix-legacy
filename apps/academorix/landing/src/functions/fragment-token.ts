/*
 * ACA-2952 (CTO 1 Dec): no code, token or secret in a URL path or query. A credential link to the site
 * carries its token in the FRAGMENT (`/delete-account#token=…`), which no server, CDN log, Page Shield
 * report or `Referer` ever sees. The page reads it in the browser, at once, and takes it out of the
 * address bar (`history.replaceState`, the router's own state handed back so Next.js only changes the
 * address bar). The same rule as `@academorix/domain` `takeFragmentCredentials`, kept here so client
 * pages do not bundle the domain package. Private pages load no analytics (analytics-private-guard.ts).
 */

/** Pure: the `key` value of a fragment (`#a=1&token=x`), and the fragment left without it. */
export function fragmentTokenOf(
  hash: string,
  key = "token",
): { token: string | null; rest: string } {
  const frag = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  const token = frag.get(key);
  frag.delete(key);
  return { token: token || null, rest: frag.toString() };
}

/** The fragment's token (browser only), taken out of the address bar; null when there is none. */
export function takeFragmentToken(key = "token"): string | null {
  if (typeof window === "undefined") return null;
  const { token, rest } = fragmentTokenOf(window.location.hash, key);
  if (!token) return null;
  try {
    const { pathname, search } = window.location;
    window.history.replaceState(
      window.history.state,
      "",
      `${pathname}${search}${rest ? `#${rest}` : ""}`,
    );
  } catch {
    // no history access (an in-app browser): the page still sends no referrer
  }
  return token;
}

/**
 * ACA-2952 u5: a page that must keep its token past a reload (the live score refreshes for a whole
 * match; the pay page comes back from Stripe with a fresh address) holds it for THIS TAB only, in
 * sessionStorage under `holdKey`, for `ttlMs`. It is never put back in the address, a cookie or a
 * request URL: the page POSTs it in a body. The fragment wins when there is one (a newer link).
 * Returns null when neither has a token, or storage is unavailable and the fragment had none.
 */
export function heldFragmentToken(
  holdKey: string,
  ttlMs: number,
  key = "token",
  now: () => number = Date.now,
): string | null {
  if (typeof window === "undefined") return null;
  const taken = takeFragmentToken(key);
  try {
    const store = window.sessionStorage;
    if (taken) {
      store.setItem(holdKey, JSON.stringify({ token: taken, until: now() + ttlMs }));
      return taken;
    }
    const raw = store.getItem(holdKey);
    if (!raw) return null;
    const held = JSON.parse(raw) as { token?: unknown; until?: unknown };
    if (typeof held.token === "string" && typeof held.until === "number" && held.until > now())
      return held.token;
    store.removeItem(holdKey);
    return null;
  } catch {
    // no storage (a private window, blocked site data): the fragment's token, for this view only
    return taken;
  }
}

/** Drops a held token (the link is dead, or the page is done with it). */
export function dropHeldToken(holdKey: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(holdKey);
  } catch {
    // no storage: nothing was held
  }
}
