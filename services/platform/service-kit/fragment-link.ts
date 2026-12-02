/**
 * @file fragment-link.ts
 * @description Purpose: the emailed link pages whose token rides the URL FRAGMENT (`#t=<token>`)
 * and reaches the server only in a POST body (ACA-2952 trace leak f2): the marketing and lead
 * unsubscribe pages and the double opt-in confirm page. Boundary: pure (no imports), so the
 * capability-URL check loads it under plain node; the endpoints do the I/O. Runtime: node.
 * Governing contract: apps/academorix/docs/src/internal/standards/security.md ("A token never rides a URL path").
 */

/*
 * Encore records the URL path of every request, sensitive or not (trace/protocol.rs:228); a
 * fragment is never sent to a server at all. So an emailed link is `<api>/<page>#t=<token>`:
 *   - GET <page> (no token on the wire) answers a page with a button and a hidden field; a small
 *     inline script (CSP nonce) copies the fragment's token into the field and wipes the fragment
 *     from the address bar. A link scanner's GET does nothing.
 *   - POST <page> with `t=<token>` in the form body does the one write.
 *   - The `List-Unsubscribe` one-click POST (RFC 8058) cannot carry a fragment, so its header URL is
 *     `<api>/<page>?t=<token>` (`oneClickUrl`): the QUERY of a sensitive raw endpoint, which Encore
 *     never records (api/endpoint.rs:724 `uri.path()`, protocol.rs:262 '<redacted>').
 *   - An OLD emailed link (`<api>/<page>/<token>`) is answered by its legacy row: GET → ONE 303 to the
 *     fragment form (never the data), POST (an old one-click) → the write, until 2027-01-31.
 * Every answer: no-store, no Referer, noindex, and a CSP that allows only the nonce'd script and
 * same-origin form posts.
 */

/** The fragment / form / query key that carries the token. */
export const LINK_TOKEN_KEY = "t";

/** The emailed link: the token in the fragment (`<base><path>#t=<token>`). */
export function fragmentLinkUrl(baseUrl: string, path: string, token: string): string {
  return `${baseUrl.replace(/\/$/, "")}${path}#${LINK_TOKEN_KEY}=${encodeURIComponent(token)}`;
}

/**
 * The `List-Unsubscribe` header URL for an emailed link: the fragment form's token moved to the
 * query (a mail provider's one-click POST sends no fragment). A link with no `#t=` is returned as
 * it is (a preferences page, an old path link).
 */
export function oneClickUrl(link: string): string {
  const at = link.indexOf(`#${LINK_TOKEN_KEY}=`);
  if (at < 0) return link;
  const token = link.slice(at + LINK_TOKEN_KEY.length + 2);
  const base = link.slice(0, at);
  return `${base}${base.includes("?") ? "&" : "?"}${LINK_TOKEN_KEY}=${token}`;
}

/**
 * The token of a POST to a link page: the form body's `t` (the page's own form), else the query's
 * `t` (a one-click POST). One value only: a repeated key is no token.
 */
export function postedLinkToken(requestUrl: string | undefined, body: string): string {
  const form = new URLSearchParams(body);
  const fromBody = form.getAll(LINK_TOKEN_KEY);
  if (fromBody.length === 1 && fromBody[0]) return fromBody[0];
  if (fromBody.length > 1) return "";
  const query = new URL(requestUrl ?? "/", "http://link.invalid").searchParams.getAll(
    LINK_TOKEN_KEY,
  );
  return query.length === 1 ? query[0]! : "";
}

/** Where an old path link (`<page>/<token>`) is sent: the fragment form of the same page. */
export function legacyLinkLocation(pagePath: string, token: string): string {
  return `${pagePath}#${LINK_TOKEN_KEY}=${encodeURIComponent(token)}`;
}

/** The headers of every answer of a link page (with the page's own script nonce). */
export function linkPageHeaders(nonce: string): Record<string, string> {
  return {
    "cache-control": "no-store",
    "content-type": "text/html; charset=utf-8",
    "referrer-policy": "no-referrer",
    "x-robots-tag": "noindex, nofollow",
    "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
  };
}

/**
 * The page's form: a hidden `t` the nonce'd script fills from the fragment, and the button. The
 * script also wipes the fragment from the address bar (history), and leaves the field empty when
 * there is none (the POST then answers "link not recognised").
 */
export function fragmentForm(button: string, nonce: string): string {
  return `<form method="post"><input type="hidden" name="${LINK_TOKEN_KEY}" value=""><button type="submit">${button}</button></form>
<script nonce="${nonce}">(function(){var m=/[#&]${LINK_TOKEN_KEY}=([^&]*)/.exec(location.hash);if(m){document.querySelector('input[name="${LINK_TOKEN_KEY}"]').value=decodeURIComponent(m[1]);}if(location.hash){history.replaceState(null,"",location.pathname);}})();</script>`;
}

/** Reads a request body as text, capped (a link page's POST is a few bytes). */
export async function readSmallBody(
  chunks: AsyncIterable<Buffer | string>,
  max = 4096,
): Promise<string> {
  const parts: Buffer[] = [];
  let n = 0;
  for await (const c of chunks) {
    const b = typeof c === "string" ? Buffer.from(c) : c;
    n += b.length;
    if (n > max) return "";
    parts.push(b);
  }
  return Buffer.concat(parts).toString("utf8");
}
