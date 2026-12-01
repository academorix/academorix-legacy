/*
 * No code, token or secret in a URL path or query, ever (ACA-2952, CTO 1 Dec 2026).
 *
 * Cloudflare Page Shield, analytics, `Referer`, proxies, CDN and API request logs and the browser
 * history all keep full page URLs. A fragment (`#token=…`) is never sent to a server and never put in
 * `Referer`. So every link that carries a credential carries it in the FRAGMENT:
 *
 *   - a link builder (an email, an SMS, a QR) writes `…/path#token=…` (`fragmentLink`, `toFragmentLink`);
 *   - the page reads the fragment at once and `history.replaceState`s it away BEFORE any third-party
 *     script or analytics loads (`takeFragmentCredentials`), then POSTs the value in a request body to the
 *     server's exchange (single-use, short TTL), which answers the next step or an httpOnly cookie;
 *   - an OLD link (the credential in the path or query) gets ONE redirect to the fragment form, with
 *     `Cache-Control: no-store` and `Referrer-Policy: no-referrer` (`legacyCredentialLocation`,
 *     `CREDENTIAL_REDIRECT_HEADERS`), and the value is never logged.
 *
 * Pure and dependency-free: services, the console (and its Worker), the website and the app share it.
 */

/** The query and fragment keys that hold a credential. Written out (never computed) for Encore types. */
export type LinkCredentialKey =
  | "token"
  | "code"
  | "t"
  | "s"
  | "otp"
  | "pin"
  | "key"
  | "secret"
  | "signature"
  | "password";

export const LINK_CREDENTIAL_KEYS = [
  "token",
  "code",
  "t",
  "s",
  "otp",
  "pin",
  "key",
  "secret",
  "signature",
  "password",
] as const satisfies readonly LinkCredentialKey[];

/** The headers of the one redirect an old credential link gets. */
export const CREDENTIAL_REDIRECT_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex",
};

const DUMMY_ORIGIN = "http://link.invalid";

/** The fragment's key/value pairs (`#a=1&b=2`, with or without the `#`). Empty for none. */
export function fragmentParams(hash: string): URLSearchParams {
  return new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
}

/**
 * A link to `path` on `base` with `values` in the fragment: `https://host/path#token=…`. `path` may
 * carry a query of non-credential values (`?lang=ar`); a credential key in it is moved to the fragment.
 */
export function fragmentLink(base: string, path: string, values: Record<string, string>): string {
  const url = new URL(path, base);
  const frag = fragmentParams(url.hash);
  for (const [k, v] of Object.entries(values)) frag.set(k, v);
  url.hash = frag.toString();
  return toFragmentLink(url.toString());
}

/**
 * The same link with every credential key of its query moved into its fragment (other query keys
 * stay). Relative links stay relative. A link with no credential in its query comes back unchanged.
 */
export function toFragmentLink(
  link: string,
  keys: readonly string[] = LINK_CREDENTIAL_KEYS,
): string {
  let url: URL;
  try {
    url = new URL(link, DUMMY_ORIGIN);
  } catch {
    return link;
  }
  const moved: [string, string][] = [];
  for (const key of keys) {
    for (const v of url.searchParams.getAll(key)) moved.push([key, v]);
    url.searchParams.delete(key);
  }
  if (moved.length === 0) return link;
  const frag = fragmentParams(url.hash);
  for (const [k, v] of moved) if (!frag.has(k)) frag.set(k, v);
  url.hash = frag.toString();
  const out = url.toString();
  return url.origin === DUMMY_ORIGIN && !link.startsWith(DUMMY_ORIGIN)
    ? out.slice(DUMMY_ORIGIN.length)
    : out;
}

/** Whether a URL (absolute or relative) carries a credential key in its query. */
export function hasQueryCredential(
  link: string,
  keys: readonly string[] = LINK_CREDENTIAL_KEYS,
): boolean {
  try {
    const url = new URL(link, DUMMY_ORIGIN);
    return keys.some((k) => url.searchParams.has(k));
  } catch {
    return false;
  }
}

/**
 * An old link's path form: `/i/<code>` becomes `/invite/accept#code=<code>`. `prefix` is matched
 * case-insensitively on the path; the rest of the path (one segment) is the credential.
 */
export interface PathCredentialRule {
  /** `/i/`, `/join/`, `/delete-account/` … (with both slashes). */
  prefix: string;
  /** The page the fragment form opens. `null` keeps the prefix without its trailing slash. */
  to: string | null;
  /** The fragment key the segment goes under. */
  key: LinkCredentialKey;
}

/** An old link's query form: `/reset-password?token=` keeps its path, the keys move to the fragment. */
export interface QueryCredentialRule {
  /** The exact path (no trailing slash), or a prefix ending in `/` for every page under it. */
  path: string;
  /** The query keys that are credentials on this page. */
  keys: readonly LinkCredentialKey[];
}

export interface CredentialLinkRules {
  paths?: readonly PathCredentialRule[];
  queries?: readonly QueryCredentialRule[];
}

const SEGMENT = /^[A-Za-z0-9._~%-]{1,512}$/;

/**
 * Where an OLD credential link redirects (path + query + fragment, same origin), or null when the URL
 * carries no credential under `rules`. The caller answers ONE redirect with `CREDENTIAL_REDIRECT_HEADERS`
 * and never logs the URL.
 */
export function legacyCredentialLocation(
  pathname: string,
  search: string,
  rules: CredentialLinkRules,
): string | null {
  const query = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const lower = pathname.toLowerCase();
  for (const rule of rules.paths ?? []) {
    const prefix = rule.prefix.toLowerCase();
    if (!lower.startsWith(prefix)) continue;
    const segment = pathname.slice(prefix.length).replace(/\/+$/, "");
    if (!segment || segment.includes("/") || !SEGMENT.test(segment)) continue;
    let value = segment;
    try {
      value = decodeURIComponent(segment);
    } catch {
      // malformed escape: the server judges the text as it is
    }
    const frag = new URLSearchParams();
    frag.set(rule.key, value);
    const to = rule.to ?? rule.prefix.replace(/\/+$/, "");
    const rest = query.toString();
    return `${to}${rest ? `?${rest}` : ""}#${frag.toString()}`;
  }
  const clean = pathname.replace(/\/+$/, "") || "/";
  for (const rule of rules.queries ?? []) {
    const under = rule.path.endsWith("/");
    if (under ? !clean.toLowerCase().startsWith(rule.path.toLowerCase()) : clean !== rule.path)
      continue;
    if (!rule.keys.some((k) => query.has(k))) continue;
    const frag = new URLSearchParams();
    for (const k of rule.keys) {
      const v = query.get(k);
      if (v !== null) frag.set(k, v);
      query.delete(k);
    }
    const rest = query.toString();
    return `${clean}${rest ? `?${rest}` : ""}#${frag.toString()}`;
  }
  return null;
}

/** What a browser page needs from `window` to take its credential out of the address bar. */
export interface FragmentWindow {
  location: { pathname: string; search: string; hash: string };
  history: {
    /** Handed back as it is: a router (Next.js) then changes the address bar only. */
    state?: unknown;
    replaceState(data: unknown, unused: string, url?: string | URL | null): void;
  };
}

/**
 * Read the credential keys from the address's fragment (and, for an old link that reached the page
 * without the server's redirect, its query), then `replaceState` them away at once, keeping the path
 * and any other query key. Call it before any third-party script or analytics loads. Returns the
 * values found (empty when none; the address is then left alone).
 */
export function takeFragmentCredentials(
  w: FragmentWindow,
  keys: readonly string[] = LINK_CREDENTIAL_KEYS,
): Record<string, string> {
  const found: Record<string, string> = {};
  const frag = fragmentParams(w.location.hash);
  const query = new URLSearchParams(w.location.search);
  for (const k of keys) {
    const v = frag.get(k) ?? query.get(k);
    if (v) found[k] = v;
    frag.delete(k);
    query.delete(k);
  }
  if (Object.keys(found).length === 0) return found;
  const rest = query.toString();
  const restFrag = frag.toString();
  try {
    w.history.replaceState(
      w.history.state ?? null,
      "",
      `${w.location.pathname}${rest ? `?${rest}` : ""}${restFrag ? `#${restFrag}` : ""}`,
    );
  } catch {
    // no history (a sandboxed frame): the values are still taken, the page asks for no referrer
  }
  return found;
}
