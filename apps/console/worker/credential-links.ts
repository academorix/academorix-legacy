/*
 * ACA-2952 (CTO 1 Dec): no code, token or secret in a URL path or query, ever. The console's emailed
 * links now carry their credential in the fragment (`/reset-password#token=…`), which no server, CDN
 * log, Page Shield report or `Referer` ever sees. An OLD link still works: this Worker answers it with
 * ONE redirect to the fragment form, `Cache-Control: no-store` and `Referrer-Policy: no-referrer`, before
 * any page is served. The Worker never logs a URL (its logging is off, wrangler.jsonc).
 *
 * The rules mirror `@academorix/domain` `legacyCredentialLocation` (kept self-contained: the Worker
 * bundles no workspace package). Only these pages: an OAuth callback's `?code=` is never touched.
 */

/** `/i/<code>` → `/invite/accept#code=<code>` (the staff invite, ACA-2144). */
const INVITE_CODE_PATH = /^\/i\/([0-9A-Za-z-]{4,16})\/?$/i;

/** Pages whose old links carried a credential in the query, and its keys. A `/`-ended path is a prefix. */
export const LEGACY_QUERY_CREDENTIALS: readonly { path: string; keys: readonly string[] }[] = [
  { path: "/invite/accept", keys: ["token", "code"] },
  { path: "/reset-password", keys: ["token"] },
  { path: "/security/wasnt-me", keys: ["token"] },
  { path: "/email/undo", keys: ["token"] },
  { path: "/ai/approve", keys: ["s"] },
  { path: "/ai/brief/stop", keys: ["t"] },
  { path: "/connect/", keys: ["code"] },
];

/**
 * Pages that receive a credential (old or new form): they send no `Referer` at all (hosts.ts
 * `referrerPolicyFor`), so a font, a link or an analytics host never learns the address.
 */
export const CREDENTIAL_PAGE = new RegExp(
  `^(?:/i/[^/]+|${LEGACY_QUERY_CREDENTIALS.map((r) =>
    r.path.endsWith("/") ? `${escapeRe(r.path)}[^/]+` : escapeRe(r.path),
  ).join("|")})/?$`,
  "i",
);

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Where an old credential link redirects (same origin; path + query + fragment), or null. Pure. */
export function legacyCredentialRedirect(url: URL): string | null {
  const invite = INVITE_CODE_PATH.exec(url.pathname)?.[1];
  if (invite) {
    const frag = new URLSearchParams({ code: invite });
    return `/invite/accept${url.search}#${frag.toString()}`;
  }
  const clean = url.pathname.replace(/\/+$/, "") || "/";
  const lower = clean.toLowerCase();
  for (const rule of LEGACY_QUERY_CREDENTIALS) {
    const match = rule.path.endsWith("/")
      ? lower.startsWith(rule.path) &&
        !lower.slice(rule.path.length).includes("/") &&
        lower.length > rule.path.length
      : lower === rule.path;
    if (!match) continue;
    const q = new URLSearchParams(url.search);
    if (!rule.keys.some((k) => q.has(k))) return null;
    const frag = new URLSearchParams(url.hash.startsWith("#") ? url.hash.slice(1) : url.hash);
    for (const k of rule.keys) {
      const v = q.get(k);
      if (v !== null && !frag.has(k)) frag.set(k, v);
      q.delete(k);
    }
    const rest = q.toString();
    return `${clean}${rest ? `?${rest}` : ""}#${frag.toString()}`;
  }
  return null;
}

/** The one redirect: never cached, no referrer, not indexed. */
export function legacyCredentialResponse(url: URL): Response | null {
  const to = legacyCredentialRedirect(url);
  if (!to) return null;
  return new Response(null, {
    status: 302,
    headers: {
      Location: to,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex",
    },
  });
}
