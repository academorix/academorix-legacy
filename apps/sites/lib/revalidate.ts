import { createHash, timingSafeEqual } from "node:crypto";

import { normalizeHost } from "./site-url";

/*
 * Pure helpers for POST /api/revalidate (no Next imports, so a node test can load this file).
 */

/** The fetch-cache tag of one host's `sites/resolve` answer (lib/site.ts tags with it). */
export const siteTag = (host: string) => `site:${host}`;

/** Most hosts one purge may name: an academy has one slug host and a few custom domains. */
export const MAX_HOSTS = 50;

/** True when `header` is `Bearer <token>`; compared in constant time on fixed-length digests. */
export function bearerMatches(header: string | null, token: string): boolean {
  const sent = /^Bearer (.+)$/.exec(header ?? "")?.[1];
  if (!sent || !token) return false;
  const digest = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(digest(sent), digest(token));
}

/** The valid, distinct hosts in a request body (`{ hosts: string[] }`), or null when malformed. */
export function hostsFrom(body: unknown): string[] | null {
  const raw = (body as { hosts?: unknown } | null)?.hosts;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_HOSTS) return null;
  const out = new Set<string>();
  for (const h of raw) {
    const host = typeof h === "string" ? normalizeHost(h) : null;
    if (!host) return null;
    out.add(host);
  }
  return [...out];
}
