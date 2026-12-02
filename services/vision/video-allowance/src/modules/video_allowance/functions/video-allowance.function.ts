import { aiTopUpExpiry, videoPackGrant, type VideoPackId } from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";

import { coded } from "#lib/errors";

/*
 * The Video Analytics packs' rules, moved as they were from tenancy's video-top-ups.action.ts
 * (ACA-2796): 1 pack = N videos, valid 12 months, spent oldest-expiring first under a row lock,
 * recorded per job so a refund goes back to the packs that paid, once. Every function runs inside
 * `withTenant` (RLS ENABLE + FORCE): the tenant is the session's, never a request field.
 */

/** Purchased videos not yet spent and not expired, and when the next ones expire. */
export async function balanceOf(
  em: EntityManager,
  now = new Date(),
): Promise<{ remaining: number; nextExpiresAt: string | null }> {
  const rows = await em.execute<{ remaining: string | number | null; next: Date | null }[]>(
    `SELECT COALESCE(SUM(videos - used), 0) AS remaining, MIN(expires_at) AS next
       FROM video_top_ups
      WHERE used < videos AND expires_at > ?`,
    [now.toISOString()],
  );
  const r = rows[0];
  return {
    remaining: Number(r?.remaining ?? 0),
    nextExpiresAt: r?.next ? new Date(r.next).toISOString() : null,
  };
}

/** One paid pack to record. */
export interface PackGrant {
  /** A current pack id, or a retired one a late webhook still grants (`videoPackGrant`). */
  pack: VideoPackId | string;
  sourceRef: string;
  amountMinor: number;
  currency: string;
  purchasedBy: string | null;
}

/** Record a paid pack under the session's tenant. Idempotent on `sourceRef`. */
export async function grantPack(em: EntityManager, g: PackGrant, now = new Date()) {
  const videos = videoPackGrant(g.pack);
  if (videos === null) return false;
  const rows = await em.execute<{ id: string }[]>(
    `INSERT INTO video_top_ups
       (tenant_id, pack, videos, amount_minor, currency, source_ref, purchased_by,
        purchased_at, expires_at)
     VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (source_ref) DO NOTHING
     RETURNING id`,
    [
      g.pack,
      videos,
      Math.max(0, Math.trunc(g.amountMinor)),
      g.currency.toUpperCase(),
      g.sourceRef,
      g.purchasedBy,
      now.toISOString(),
      aiTopUpExpiry(now).toISOString(),
    ],
  );
  return rows.length > 0;
}

/**
 * Spend `count` videos for one job from the packs that expire first, each under a row lock.
 * Idempotent per job: a job that already spent answers what it spent and spends nothing more.
 */
export async function spendPacks(em: EntityManager, refId: string, count: number) {
  const prior = await em.execute<{ n: string | number | null }[]>(
    `SELECT COALESCE(SUM(videos), 0) AS n FROM video_top_up_spends
      WHERE ref_id = ? AND refunded_at IS NULL`,
    [refId],
  );
  const already = Number(prior[0]?.n ?? 0);
  if (already > 0) return already;
  let left = count;
  while (left > 0) {
    const rows = await em.execute<{ id: string; taken: number | string }[]>(
      `WITH pack AS (
         SELECT id, LEAST(videos - used, ?) AS take FROM video_top_ups
          WHERE used < videos AND expires_at > now()
          ORDER BY expires_at, purchased_at
          LIMIT 1 FOR UPDATE SKIP LOCKED)
       UPDATE video_top_ups t SET used = t.used + pack.take
         FROM pack WHERE t.id = pack.id
       RETURNING t.id AS id, pack.take AS taken`,
      [left],
    );
    const taken = Number(rows[0]?.taken ?? 0);
    if (taken <= 0 || !rows[0]) break;
    await em.execute(
      `INSERT INTO video_top_up_spends (tenant_id, ref_id, top_up_id, videos)
       VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?)`,
      [refId, rows[0].id, taken],
    );
    left -= taken;
  }
  return count - left;
}

/** Give back the videos one job spent, to the packs that paid them, once. */
export async function refundPacks(em: EntityManager, refId: string) {
  const rows = await em.execute<{ top_up_id: string; videos: number | string }[]>(
    `UPDATE video_top_up_spends SET refunded_at = now()
      WHERE ref_id = ? AND refunded_at IS NULL
      RETURNING top_up_id, videos`,
    [refId],
  );
  let n = 0;
  for (const r of rows) {
    const v = Number(r.videos);
    await em.execute(`UPDATE video_top_ups SET used = GREATEST(0, used - ?) WHERE id = ?`, [
      v,
      r.top_up_id,
    ]);
    n += v;
  }
  return n;
}

const REF = /^[A-Za-z0-9_-]{1,64}$/;

/** A job reference: 1–64 letters, digits, `_` or `-`. */
export function refOf(ref: unknown): string {
  const r = typeof ref === "string" ? ref.trim() : "";
  if (!REF.test(r))
    throw coded.invalidArgument(
      "video_allowance_refid_is_required_1_64_letters_digits",
      "refId is required (1–64 letters, digits, _ or -)",
    );
  return r;
}

/** A spend's count: a whole number 1–100. */
export function countOf(n: unknown): number {
  const count = Math.trunc(Number(n));
  if (!Number.isInteger(count) || count < 1 || count > 100)
    throw coded.invalidArgument("video_allowance_count_must_be_1_100", "count must be 1–100");
  return count;
}
