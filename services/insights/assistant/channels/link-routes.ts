import { fromPublicId, toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import type { AssistantChannel } from "../security/channel-rules";

/*
 * ACA-2718 — `assistant_channel_routes` (29_channel_link_routes.up.sql): which academy a chat
 * sender's one live link is in. Global by design (ids and a hash only), read and written by this
 * service's code only, never from a request field. The link row in that academy is the truth: a
 * route only says where to look, and channels/link.ts reads the link there under RLS and checks it.
 */

/** The academy and link a sender's route points at, or null. */
export async function routeOf(
  em: EntityManager,
  channel: AssistantChannel,
  hash: string,
): Promise<{ tenantId: string; linkId: string } | null> {
  const rows = await em
    .getConnection()
    .execute<{ tenant_id: string; link_id: string }[]>(
      "SELECT tenant_id::text AS tenant_id, link_id::text AS link_id FROM assistant_channel_routes WHERE channel = ? AND sender_hash = ?",
      [channel, hash],
    );
  const r = rows[0];
  return r
    ? {
        tenantId: toPublicId("tenant", r.tenant_id),
        linkId: toPublicId("aiChannelLink", r.link_id),
      }
    : null;
}

/** Point a sender at this link (one route per channel and sender: a new link replaces the old). */
export async function setRoute(
  em: EntityManager,
  r: { channel: AssistantChannel; hash: string; tenantId: string; linkId: string; at: Date },
): Promise<void> {
  await em.execute(
    `INSERT INTO assistant_channel_routes (channel, sender_hash, tenant_id, link_id, created_at)
     VALUES (?, ?, ?::uuid, ?::uuid, ?)
     ON CONFLICT (channel, sender_hash)
     DO UPDATE SET tenant_id = EXCLUDED.tenant_id, link_id = EXCLUDED.link_id, created_at = EXCLUDED.created_at`,
    [
      r.channel,
      r.hash,
      fromPublicId("tenant", r.tenantId),
      fromPublicId("aiChannelLink", r.linkId),
      r.at,
    ],
  );
}

/**
 * Drop this academy's routes whose link is no longer live here (revoked, deleted, or no longer
 * that sender's). Run inside `withTenant` for the academy: the link check reads under its RLS.
 */
export async function pruneRoutes(em: EntityManager, tenantId: string): Promise<void> {
  await em.execute(
    `DELETE FROM assistant_channel_routes r
     WHERE r.tenant_id = ?::uuid
       AND NOT EXISTS (
         SELECT 1 FROM assistant_channel_links l
         WHERE l.id = r.link_id AND l.revoked_at IS NULL
           AND l.channel = r.channel AND l.sender_hash = r.sender_hash
       )`,
    [fromPublicId("tenant", tenantId)],
  );
}
