import { createHash, timingSafeEqual } from "node:crypto";

import { normalizeHost } from "./site-url.function.ts";

/*
 * Pure helpers for POST /api/revalidate (no Next imports, so a node test can load this file).
 */

/** The data-cache tag of one host's `sites/resolve` answer (src/functions/site.function.ts tags with it). */
export const siteTag = (host: string) => `site:${host}`;

/**
 * Every host's cached answer carries this tag too: publishing the platform's word catalogue changes
 * every site, so marketing posts `{ "words": true }` to /api/revalidate and all of them are
 * expired at once (a changed phrase shows on the next visit, not up to a minute later).
 */
export const WORDS_TAG = "sites-words";

/** True when a purge body asks for the word catalogue's tag (`{ words: true }`). */
export const wantsWords = (body: unknown): boolean =>
  (body as { words?: unknown } | null)?.words === true;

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
  // A words purge names no host.
  if (wantsWords(body) && (body as { hosts?: unknown }).hosts === undefined) return [];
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
