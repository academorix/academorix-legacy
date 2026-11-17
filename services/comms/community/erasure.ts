// Academorix file contract:
// Purpose: erasure, part of this unit.
// Boundary: what erasure declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { error } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";

import {
  handleTenantErasure,
  type ErasureHandledPublisher,
  type TenantErasureResult,
} from "../../lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../platform/tenancy/events";
import { withTenant } from "@academorix/db";

import { LiveRow, PostRow, ClipUploadRow } from "./src/modules/feed/models/entities.model";
import { getOrm } from "./orm";
import { videoCleanupProvider } from "./src/modules/live/services/video-registry.service";

/*
 * community's part of tenant erasure (docs/policies/tenant-erasure.md): on `due`, hard-delete
 * every tenant-owned table — posts and comments (their keep-guard admits the erasure path
 * whatever `retain_until` says), reactions, reports, the moderation trail, blocks, follows,
 * story views, rules acceptances, live sessions and the athlete facts. The photos themselves
 * are files' rows (purpose `community_media`) and go with files' own erasure handler; clips,
 * streams and replays are deleted at the video provider first (ADR 0034).
 * `requested` / `cancelled` change nothing. Idempotent: a redelivery deletes zero rows.
 *
 * A provider error other than "not found" (a revoked token, an outage) throws before any row is
 * deleted, so the references survive for the retry; the subscription retries with backoff for
 * about eight days and every failure is logged as an error naming the academy, the sign for ops
 * that it is stuck in `erasing` (re-review 2026-11-12, 1b; docs/runbooks/cloudflare-stream-setup.md).
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return eraseCommunityTenant(msg, (m) => tenantErasureHandled.publish(m));
}

/** The handler with its receipt publisher passed in (the test captures the receipt). */
export async function eraseCommunityTenant(
  msg: TenantErasureRequestedV1,
  publish: ErasureHandledPublisher,
): Promise<TenantErasureResult | null> {
  // Video lives at the provider, outside any database: delete it before the rows that name it
  // go. A redelivery finds no rows and deletes nothing.
  if (msg.version === 1 && msg.kind === "due") {
    const provider = videoCleanupProvider();
    const orm = await getOrm();
    const refs = await withTenant(orm, { tenantID: msg.tenantId }, async (em) => ({
      posts: await em.find(PostRow, { mediaPurgedAt: null }),
      lives: await em.find(LiveRow, { streamRef: { $ne: null } }),
      // Uploaded clips never posted (finding G).
      unposted: await em.find(ClipUploadRow, { usedAt: null }),
    }));
    if (provider) {
      try {
        for (const p of refs.posts)
          for (const m of p.media)
            if (m.kind === "video" && m.assetRef) await provider.deleteAsset(m.assetRef);
        for (const l of refs.lives) if (l.streamRef) await provider.deleteStream(l.streamRef);
        for (const c of refs.unposted) await provider.deleteAsset(c.assetRef);
      } catch (e) {
        error(
          e,
          "community erasure: a video provider delete failed; the academy stays erasing until a retry succeeds",
          {
            tenantId: msg.tenantId,
            provider: provider.key,
          },
        );
        throw e;
      }
    }
  }
  return handleTenantErasure(publish, "community", await getOrm(), msg, {
    globalTables: { known_tenants: "tenant_id" },
    // post_versions refuses a read without it (review S4); the delete must see the rows.
    restrictedSettings: ["app.community_oversight"],
  });
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "community-tenant-erasure", {
  handler: onTenantErasure,
  // 1 min doubling to 6 h, 40 tries: about eight days for a revoked token to be replaced
  // before the message dead-letters (then re-drive `due`; runbook).
  retryPolicy: { minBackoff: "1m", maxBackoff: "6h", maxRetries: 40 },
});
