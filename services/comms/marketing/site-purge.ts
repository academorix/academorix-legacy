import { secret } from "encore.dev/config";
import { warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { envConfig } from "../../lib/env-config";
import { readAppSecret } from "../../lib/secrets";

/*
 * Publish → purge (ADR-0021, row 15.22). `apps/sites/sites` caches each host's `GET /sites/resolve`
 * answer for 60 s under the tag `site:<host>`. When an academy publishes its website this posts
 * every host of that academy (slug host + verified website custom domains, from tenancy) to the
 * Worker's `POST /api/revalidate`, so visitors see the new site on their next visit.
 *
 *   - The call goes to `envConfig().sites.purgeOrigin` only — the Worker on a host we own. The
 *     token is never sent to an academy's own domain (its DNS is theirs to repoint).
 *   - Token by NAME, value set by a human: `SitesRevalidateToken` here, the same value as the
 *     Worker secret SITES_REVALIDATE_TOKEN. No origin or no token = no call (and never under
 *     `encore test`): the site still updates when the 60 s window ends.
 *   - Best effort: a failed purge never fails the publish. Logs carry the host count and the
 *     HTTP status only.
 */

const revalidateToken = secret("SitesRevalidateToken");

const PURGE_TIMEOUT_MS = 5_000;
/** The Worker refuses more hosts than this per call (apps/sites/sites/src/functions/revalidate.function.ts MAX_HOSTS). */
const HOSTS_PER_CALL = 50;

export interface PurgeRequest {
  url: string;
  headers: Record<string, string>;
  body: string;
}

/** The Worker calls that purge `hosts` (pure): none without an origin, a token or a host. */
export function purgeRequests(
  origin: string,
  token: string | undefined,
  hosts: readonly string[],
): PurgeRequest[] {
  if (!origin || !token || hosts.length === 0) return [];
  const out: PurgeRequest[] = [];
  for (let i = 0; i < hosts.length; i += HOSTS_PER_CALL)
    out.push({
      url: `${origin.replace(/\/+$/, "")}/api/revalidate`,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ hosts: hosts.slice(i, i + HOSTS_PER_CALL) }),
    });
  return out;
}

/**
 * The Worker call that expires every host's cached answer (pure): the platform's word catalogue
 * was published, so every site's words changed (`{ "words": true }`, apps/sites/sites/src/functions/revalidate.function.ts).
 * None without an origin or a token.
 */
export function wordsPurgeRequest(origin: string, token: string | undefined): PurgeRequest | null {
  if (!origin || !token) return null;
  return {
    url: `${origin.replace(/\/+$/, "")}/api/revalidate`,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ words: true }),
  };
}

/** Expire the cached answer of every site: the word catalogue has a new version. Never throws. */
export async function purgeWordsCache(): Promise<void> {
  const r = wordsPurgeRequest(envConfig().sites.purgeOrigin, readAppSecret(revalidateToken));
  if (!r) return;
  try {
    const res = await fetch(r.url, {
      method: "POST",
      headers: r.headers,
      body: r.body,
      signal: AbortSignal.timeout(PURGE_TIMEOUT_MS),
    });
    if (!res.ok) warn("site words purge refused", { status: res.status });
  } catch (e) {
    warn("site words purge failed", { reason: e instanceof Error ? e.name : "unknown" });
  }
}

/** Expire the cached website of every host of this academy. Never throws. */
export async function purgeSiteCache(tenantId: string): Promise<void> {
  const origin = envConfig().sites.purgeOrigin;
  const token = readAppSecret(revalidateToken);
  if (!origin || !token) return;
  try {
    const { hosts } = await tenancy.academySiteHosts({ tenantId });
    for (const r of purgeRequests(origin, token, hosts)) {
      const res = await fetch(r.url, {
        method: "POST",
        headers: r.headers,
        body: r.body,
        signal: AbortSignal.timeout(PURGE_TIMEOUT_MS),
      });
      if (!res.ok) warn("site cache purge refused", { status: res.status, hosts: hosts.length });
    }
  } catch (e) {
    warn("site cache purge failed", { reason: e instanceof Error ? e.name : "unknown" });
  }
}
