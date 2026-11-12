import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "../../lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../platform/tenancy/events";
import { withTenant } from "@academorix/db";

import { LiveRow, PostRow, ClipUploadRow } from "./entities";
import { getOrm } from "./orm";
import { videoProvider } from "./video/registry";

/*
 * community's part of tenant erasure (docs/policies/tenant-erasure.md): on `due`, hard-delete
 * every tenant-owned table — posts and comments (their keep-guard admits the erasure path
 * whatever `retain_until` says), reactions, reports, the moderation trail, blocks, follows,
 * story views, rules acceptances, live sessions and the athlete facts. The photos themselves
 * are files' rows (purpose `community_media`) and go with files' own erasure handler; clips,
 * streams and replays are deleted at the video provider first (ADR 0034).
 * `requested` / `cancelled` change nothing. Idempotent: a redelivery deletes zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  // Video lives at the provider, outside any database: delete it before the rows that name it
  // go. A redelivery finds no rows and deletes nothing.
  if (msg.version === 1 && msg.kind === "due") {
    const provider = videoProvider();
    const orm = await getOrm();
    const refs = await withTenant(orm, { tenantID: msg.tenantId }, async (em) => ({
      posts: await em.find(PostRow, { mediaPurgedAt: null }),
      lives: await em.find(LiveRow, { streamRef: { $ne: null } }),
      // Uploaded clips never posted (finding G).
      unposted: await em.find(ClipUploadRow, { usedAt: null }),
    }));
    if (provider) {
      for (const p of refs.posts)
        for (const m of p.media)
          if (m.kind === "video" && m.assetRef) await provider.deleteAsset(m.assetRef);
      for (const l of refs.lives) if (l.streamRef) await provider.deleteStream(l.streamRef);
      for (const c of refs.unposted) await provider.deleteAsset(c.assetRef);
    }
  }
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "community",
    await getOrm(),
    msg,
    {
      globalTables: { known_tenants: "tenant_id" },
      // post_versions refuses a read without it (review S4); the delete must see the rows.
      restrictedSettings: ["app.community_oversight"],
    },
  );
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "community-tenant-erasure", {
  handler: onTenantErasure,
});
