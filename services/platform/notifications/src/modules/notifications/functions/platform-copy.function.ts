import type { EntityManager } from "@mikro-orm/postgresql";

import type { CopyRow } from "../services/copy.service";

/*
 * The platform's default wording (move 7): the layer between an academy's own published copy and
 * the code's text. Read-only here; the Ops endpoints that write it are in platform-copy-api.ts.
 * A language whose newest version is `withdrawn` has no platform wording: the code's text is used.
 * The table is global by design (migration 28), so the read runs on whatever manager the render
 * already holds. One row per language: the newest published version.
 *
 * Cached per key and channel for a minute in this process, so a notification costs no extra query
 * once a key has been seen (most keys have no platform row: the empty answer is cached too).
 */

const TTL_MS = 60_000;
const cache = new Map<string, { at: number; rows: CopyRow[] }>();

/** Drop what was read (a platform publish on this instance; tests). */
export function clearPlatformCopyCache(): void {
  cache.clear();
}

export async function publishedPlatformCopy(
  em: EntityManager,
  key: string,
  channel: string,
  now = Date.now(),
): Promise<CopyRow[]> {
  const id = `${key}|${channel}`;
  const hit = cache.get(id);
  if (hit && now - hit.at < TTL_MS) return hit.rows;
  // The newest non-draft row per language decides: published serves, withdrawn = the code's text.
  const latest = await em.execute<(CopyRow & { status: string })[]>(
    `SELECT DISTINCT ON (locale) locale, subject, body, status
       FROM platform_copy_versions
      WHERE key = ? AND channel = ? AND status <> 'draft'
      ORDER BY locale, version DESC`,
    [key, channel],
  );
  const rows = latest
    .filter((r) => r.status === "published")
    .map(({ locale, subject, body }) => ({ locale, subject, body }));
  cache.set(id, { at: now, rows });
  return rows;
}
