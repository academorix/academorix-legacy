// Host handling of the authority-host Worker. The host decides everything: which authority this
// page belongs to is whatever the API says about the host the request arrived on, never a query
// parameter or a header the visitor can set.

import type { HostPolicy } from "./headers.ts";

/** A host as the API compares it: lower case, no port, no trailing dot; `null` when it is not a host name. */
export function cleanHost(input: string | null | undefined): string | null {
  const h = (input ?? "").trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  // At least two labels (`oversight.nysa.localhost`), letters, digits and hyphens, no IP address.
  if (!/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/.test(h))
    return null;
  return h;
}

/** The base URL without a trailing slash; `null` when it is not an http(s) origin. */
export function originOf(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const u = new URL(value);
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
  } catch {
    return null;
  }
}

/** What the API says a host is (`GET /public/sign-in/context?host=`): an authority's, or nobody's. */
export async function resolveAuthorityHost(
  host: string,
  apiOrigin: string,
  f: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const res = await f(`${apiOrigin}/public/sign-in/context?host=${encodeURIComponent(host)}`, {
      headers: { accept: "application/json" },
    });
    if (!res.ok) return false;
    const body = (await res.json()) as { outcome?: unknown; realm?: { kind?: unknown } | null };
    return body.outcome === "found" && body.realm?.kind === "authority";
  } catch {
    return false;
  }
}

/** How long an answer about a host is kept: long enough that a crawler's burst is one call, short enough that a changed choice shows. */
export const POLICY_TTL_MS = 5 * 60_000;
export const POLICY_UNKNOWN_TTL_MS = 60_000;

const policyCache = new Map<string, { at: number; policy: HostPolicy | null }>();

/** Empties the cache (a test, or a deploy that wants the answers asked again). */
export function clearHostPolicyCache(): void {
  policyCache.clear();
}

/**
 * What headers need to know about a host: its surface and whether its authority let search engines list the
 * public register (`GET /public/sign-in/context?host=`, `realm.surface` and `indexing`). `null` when the host is
 * not an authority's or the API did not answer: the caller then treats every page as not indexable. Asked only for
 * the pages that could be indexable, kept for five minutes per host (one minute when the answer was `null`).
 */
export async function resolveHostPolicy(
  host: string,
  apiOrigin: string,
  f: typeof fetch = fetch,
  now: number = Date.now(),
): Promise<HostPolicy | null> {
  const kept = policyCache.get(host);
  if (kept && now - kept.at < (kept.policy ? POLICY_TTL_MS : POLICY_UNKNOWN_TTL_MS))
    return kept.policy;
  let policy: HostPolicy | null = null;
  try {
    const res = await f(`${apiOrigin}/public/sign-in/context?host=${encodeURIComponent(host)}`, {
      headers: { accept: "application/json" },
    });
    if (res.ok) {
      const body = (await res.json()) as {
        outcome?: unknown;
        realm?: { kind?: unknown; surface?: unknown } | null;
        indexing?: unknown;
      };
      const surface = body.realm?.surface;
      if (body.outcome === "found" && body.realm?.kind === "authority")
        policy = {
          surface:
            surface === "officials" || surface === "register" || surface === "portal"
              ? surface
              : null,
          // Only an explicit yes lists anything.
          indexing: body.indexing === true,
        };
    }
  } catch {
    policy = null;
  }
  // The map is small and bounded by the hosts that ask; never grow it without limit.
  if (policyCache.size > 500) policyCache.clear();
  policyCache.set(host, { at: now, policy });
  return policy;
}
