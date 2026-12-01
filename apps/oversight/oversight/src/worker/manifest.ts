// The web app manifest of an authority host. `public/manifest.webmanifest` is the default for every host; on an
// authority's own host the Worker answers `/manifest.webmanifest` with the same file where only the authority's
// public facts change: `name`, `short_name` and `theme_color` (its published brand accent). The icons, the
// start address, the scope and `background_color` (the page's own dark) stay the default's.
//
// The facts come from the same call the Worker already makes for a host (`GET /public/sign-in/context?host=`,
// src/worker/hosts.ts): presentation-safe fields only, never a person, a token or a secret. A host that is not an
// authority's, a failed call or a brand that is not published (`accent: null`) leaves the default untouched.

import { POLICY_TTL_MS, POLICY_UNKNOWN_TTL_MS } from "./hosts.ts";

/** What a host's manifest takes from the sign-in context. */
export interface HostIdentity {
  name: string;
  shortName: string;
  /** `#rrggbb`, or `null` while the authority has not published its brand. */
  accent: string | null;
}

/** The longest name a manifest carries: an install prompt shows it on one line. */
const NAME_MAX = 60;
const SHORT_NAME_MAX = 16;

/** A name as one clean line of at most `max` characters (no control characters), or `null` when nothing is left. */
export function cleanName(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const line = [...value]
    .map((ch) => {
      const c = ch.codePointAt(0) ?? 0;
      const control = c < 0x20 || (c >= 0x7f && c <= 0x9f) || c === 0x2028 || c === 0x2029;
      return control ? " " : ch;
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  if (!line) return null;
  return [...line].slice(0, max).join("").trim() || null;
}

/** `#rrggbb` in lower case, or `null`: nothing else reaches `theme_color`. */
export function cleanAccent(value: unknown): string | null {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null;
}

/**
 * The identity an authority host's manifest shows, from the body of the sign-in context; `null` when the body
 * is not an authority's. Only the English name is used (the manifest has one `name`; the wire's `realm.name`
 * is a plain string).
 */
export function identityFromContext(body: unknown): HostIdentity | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as {
    outcome?: unknown;
    realm?: { kind?: unknown; name?: unknown; shortName?: unknown } | null;
    brand?: { accent?: unknown } | null;
  };
  if (b.outcome !== "found" || b.realm?.kind !== "authority") return null;
  const rawName = b.realm.name;
  const name = cleanName(
    typeof rawName === "object" && rawName !== null ? (rawName as { en?: unknown }).en : rawName,
    NAME_MAX,
  );
  const shortName =
    cleanName(b.realm.shortName, SHORT_NAME_MAX) ?? (name ? cleanName(name, SHORT_NAME_MAX) : null);
  if (!name || !shortName) return null;
  return { name, shortName, accent: cleanAccent(b.brand?.accent) };
}

const identityCache = new Map<string, { at: number; identity: HostIdentity | null }>();

/** Empties the cache (a test, or a deploy that wants the answers asked again). */
export function clearHostIdentityCache(): void {
  identityCache.clear();
}

/**
 * What the API says this host is, kept five minutes per host (one minute when it was nobody's or the call
 * failed). `null` means "serve the default manifest".
 */
export async function resolveHostIdentity(
  host: string,
  apiOrigin: string,
  f: typeof fetch = fetch,
  now: number = Date.now(),
): Promise<HostIdentity | null> {
  const kept = identityCache.get(host);
  if (kept && now - kept.at < (kept.identity ? POLICY_TTL_MS : POLICY_UNKNOWN_TTL_MS))
    return kept.identity;
  let identity: HostIdentity | null = null;
  try {
    const res = await f(`${apiOrigin}/public/sign-in/context?host=${encodeURIComponent(host)}`, {
      headers: { accept: "application/json" },
    });
    if (res.ok) identity = identityFromContext(await res.json());
  } catch {
    identity = null;
  }
  if (identityCache.size > 500) identityCache.clear();
  identityCache.set(host, { at: now, identity });
  return identity;
}

/** The default manifest with one authority's name, short name and (when published) accent. Never mutates its input. */
export function manifestFor(
  base: Record<string, unknown>,
  identity: HostIdentity,
): Record<string, unknown> {
  return {
    ...base,
    name: identity.name,
    short_name: identity.shortName,
    ...(identity.accent ? { theme_color: identity.accent } : {}),
  };
}

/** How long a host's manifest may be kept by a browser or the edge: a changed brand shows within minutes. */
export const MANIFEST_CACHE_CONTROL = "public, max-age=300";
export const MANIFEST_TYPE = "application/manifest+json; charset=utf-8";
