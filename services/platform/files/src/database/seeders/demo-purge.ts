import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";

import { coded } from "../../../../../lib/errors";
import { reviewSeedAllowed, type SeedEnvironment } from "../../../../../lib/seed/policy";
import { REVIEW_TENANT } from "../../../../../lib/seed/review-world";
import {
  purgeAllRows,
  purgeReviewTenantRows,
  type PurgeAllRequest,
  type PurgeAllResponse,
  type PurgeReviewTenantRequest,
} from "../../../../../lib/seed/purge-all";
import {
  purgeSampleRows,
  type PurgeSampleRequest,
  type PurgeSampleResponse,
} from "../../../../../lib/seed/sample-data";
import { fileObjectKeys } from "../../modules/files/actions/api";
import {
  attemptCleanup,
  cleanupRows,
  recordCleanup,
  type CleanupBucketName,
  type CleanupKey,
  type RemoveOnlyBucket,
} from "../../modules/files/actions/object-cleanup";
import { getOrm } from "../orm";

/*
 * `purgeAll` — the full wipe of this service's own database for `POST /ops/reset-demo`
 * (services/lib/seed/purge-all.ts): every row of every app table, tenant by tenant inside
 * `withTenant` (RLS stays FORCE), then the global tables; schema and migrations kept.
 * Private; refused (not_found) in production, always, whatever the caller.
 */
export const purgeAll = api(
  { expose: false, method: "POST", path: "/internal/files/demo/purge-all" },
  async (req: PurgeAllRequest): Promise<PurgeAllResponse> =>
    purgeAllRows("files", await getOrm(), req),
);

/*
 * Objects and the demo wipes (C-12 step 4, docs/plans/c12-file-deletion-failures-2026-11-17.md
 * 2.6, 6.4 item 6). `purgeAll` and `purgeSample` delete rows only and leave their objects in the
 * buckets, by design: they run in non-production environments, whose buckets are throwaway.
 * The review academy's refresh also runs in production, so `purgeReviewTenant` records every
 * object key of the tenant's files in `object_cleanup` BEFORE its rows go, then removes the
 * objects. No storage call runs inside an open transaction (F34): the record, the row purge and
 * the removals are separate steps.
 */

export interface ReviewPurgeDeps {
  env?: SeedEnvironment;
  /** Test seam: the recorder (a failure must stop the purge). */
  record?: typeof recordCleanup;
  /** Test seam: the buckets `attemptCleanup` removes from. */
  buckets?: Record<CleanupBucketName, RemoveOnlyBucket>;
}

interface FileKeyRow {
  purpose: string;
  owner_id: string | null;
  object_key: string;
  mime: string;
  size_bytes: number | string;
  variants: string[] | null;
}

/** Every object key of the tenant's `files` rows; an explicit tenant predicate, like the purge. */
async function reviewFileKeys(orm: MikroORM, tenantId: string): Promise<CleanupKey[]> {
  const rows = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute<FileKeyRow[]>(
      `SELECT purpose, owner_id, object_key, mime, size_bytes, variants FROM files
        WHERE tenant_id = ?::uuid`,
      [fromPublicId("tenant", tenantId)],
    ),
  );
  return rows.flatMap((r) =>
    fileObjectKeys({
      purpose: r.purpose,
      ownerId: r.owner_id,
      objectKey: r.object_key,
      mime: r.mime,
      sizeBytes: Number(r.size_bytes),
      variants: r.variants ?? [],
    }),
  );
}

/**
 * The review academy's refresh for `files`: record the tenant's object keys (`review_purge`), purge
 * the rows (`purgeReviewTenantRows`), then try the removals; a failed one stays in
 * `object_cleanup` for the hourly sweep. If recording fails nothing is purged (the error
 * propagates), so no key is lost. If the purge fails or leaves rows behind, the entries of the
 * keys whose rows still exist are taken back, so the sweep never removes an object a row stands for.
 */
export async function purgeReviewTenantWithCleanup(
  orm: MikroORM,
  req: PurgeReviewTenantRequest,
  deps: ReviewPurgeDeps = {},
): Promise<PurgeAllResponse> {
  const env = deps.env ?? appMeta().environment;
  // The purge's own guards, first: nothing is recorded for a purge that will be refused.
  if (!reviewSeedAllowed(env)) throw coded.notFound("seed_not_available", "not found");
  if (req.slug !== REVIEW_TENANT.slug)
    throw coded.failedPrecondition(
      "seed_review_purge_only",
      "only the review academy may be purged this way",
    );
  const keys = await reviewFileKeys(orm, req.tenantId);
  // Entries are committed before the purge runs, so they start one hour out: the hourly sweep
  // cannot remove an object whose row the purge then keeps; only this function's attempt below
  // touches them first (review of step 4, WARN 1).
  if (keys.length)
    await withGlobal(orm, (em) =>
      (deps.record ?? recordCleanup)(em, cleanupRows(req.tenantId, "review_purge", keys), {
        notBefore: new Date(Date.now() + 60 * 60_000),
      }),
    );
  let answer: PurgeAllResponse | undefined;
  let failure: unknown;
  try {
    answer = await purgeReviewTenantRows("files", orm, req, {}, env);
  } catch (e) {
    failure = e;
  }
  if (keys.length) {
    const kept = new Set((await reviewFileKeys(orm, req.tenantId)).map((k) => k.objectKey));
    if (kept.size)
      await withGlobal(orm, async (em) => {
        for (const k of keys)
          if (kept.has(k.objectKey))
            await em.execute(
              "DELETE FROM object_cleanup WHERE bucket = ? AND object_key = ? AND reason = 'review_purge'",
              [k.bucket, k.objectKey],
            );
      });
    if (!failure)
      await attemptCleanup(
        keys.filter((k) => !kept.has(k.objectKey)),
        deps.buckets,
      );
  }
  if (failure) throw failure;
  return answer!;
}

/**
 * `purgeReviewTenant` — the App Store review academy's refresh (tenancy/review-run.ts): that one
 * tenant's rows only, `WHERE tenant_id = …` on every statement; the slug is asserted first. The
 * one purge allowed in production. Its objects are recorded and removed too. Private.
 */
export const purgeReviewTenant = api(
  { expose: false, method: "POST", path: "/internal/files/demo/purge-review" },
  async (req: PurgeReviewTenantRequest): Promise<PurgeAllResponse> =>
    purgeReviewTenantWithCleanup(await getOrm(), req),
);

/**
 * `purgeSample` — "Remove sample data" (tenancy/sample.ts): only the rows of this tenant that
 * reference a registered sample id (services/lib/seed/sample-data.ts). Private; runs everywhere.
 */
export const purgeSample = api(
  { expose: false, method: "POST", path: "/internal/files/sample/purge" },
  async (req: PurgeSampleRequest): Promise<PurgeSampleResponse> =>
    purgeSampleRows("files", await getOrm(), req),
);
