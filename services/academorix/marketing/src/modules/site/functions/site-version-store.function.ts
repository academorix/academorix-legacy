import { randomBytes } from "node:crypto";

import { upgradeSite, type SiteDocument, type SiteDocumentV2 } from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";

import { tid } from "../../campaigns/services/tenant-sql.service";

/*
 * Where the website's published versions are written (`site_versions`, migration 16; read and
 * restored by `site-versions.ts`). Kept apart from the endpoints so the publish (`site-v2.ts`) can
 * call it without importing them.
 */

/** The last this many publishes are kept per academy … */
export const SITE_VERSIONS_KEPT = 50;
/** … and none older than this. */
export const SITE_VERSIONS_MAX_AGE_DAYS = 365;

const json = (d: unknown) => JSON.stringify(d);

/**
 * Keep the document a publish just made live (call inside the publish's transaction, after its
 * UPDATE succeeded), then trim to the last 50 and the last 12 months.
 */
export async function recordSiteVersion(
  em: EntityManager,
  v: {
    document: SiteDocumentV2;
    previous: SiteDocument | SiteDocumentV2 | null;
    draftVersion: number;
    publishedBy: string;
  },
): Promise<void> {
  const t = tid(em);
  const previous = v.previous ? upgradeSite(v.previous) : null;
  await em.execute(
    `INSERT INTO site_versions
       (tenant_id, id, seq, document, previous, draft_version, published_by, published_at)
     VALUES (?::uuid, ?, COALESCE((SELECT max(seq) FROM site_versions WHERE tenant_id = ?::uuid), 0) + 1,
             ?::jsonb, ?::jsonb, ?, ?::uuid, now())`,
    [
      t,
      `sv_${randomBytes(9).toString("base64url")}`,
      t,
      json(v.document),
      previous ? json(previous) : null,
      v.draftVersion,
      v.publishedBy,
    ],
  );
  await em.execute(
    `DELETE FROM site_versions
      WHERE tenant_id = ?::uuid
        AND (seq <= (SELECT max(seq) FROM site_versions WHERE tenant_id = ?::uuid) - ?
             OR published_at < now() - make_interval(days => ?))`,
    [t, t, SITE_VERSIONS_KEPT, SITE_VERSIONS_MAX_AGE_DAYS],
  );
}
