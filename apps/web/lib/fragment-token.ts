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
