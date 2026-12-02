import { aiCreditMonth, aiCreditPeriodStart } from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";

import { coded } from "#lib/errors";

/*
 * The usage ledger's rows (ACA-2797), the SQL part: `video_usage` read and written inside
 * `withTenant` (RLS ENABLE + FORCE), so the tenant is always the session's. Moved from platform/ai
 * video-allowance.ts with the same rules; raw SQL like the rest of this service (no entities).
 */

export type VideoReservationStatus = "reserved" | "settled" | "released" | "unmetered";

/** Releasing reasons the video service may give (`unpaid` is the ledger's own, after a race). */
export type VideoReleaseReason = "failed" | "cancelled";
export const VIDEO_RELEASE_REASONS = [
  "failed",
  "cancelled",
] as const satisfies readonly VideoReleaseReason[];

export interface VideoReservationWire {
  /** False while `ai.video.allowance` is off and nothing was reserved: nothing was written. */
  metered: boolean;
  refId: string;
  status: VideoReservationStatus;
  /** What the footage counts as (ceil(minutes / 120), at least 1); 0 when unmetered. */
  videos: number;
  /** Paid from the plan's monthly videos. */
  planVideos: number;
  /** Paid from purchased video packs. */
  topUpVideos: number;
  /** False when this call changed nothing (a retry, or already in that state). */
  changed: boolean;
}

/** One `video_usage` row as the ledger reads it. */
export interface UsageRow {
  ref_id: string;
  minutes: number | string;
  videos: number | string;
  plan_videos: number | string;
  top_up_videos: number | string;
  status: string;
}

export const USAGE_COLUMNS = "ref_id, minutes, videos, plan_videos, top_up_videos, status";

const REF = /^[A-Za-z0-9_-]{1,64}$/;

/** A job id, 1–64 letters, digits, `_` or `-` (the code callers already handle is ai's). */
export function usageRefOf(ref: unknown): string {
  const r = typeof ref === "string" ? ref.trim() : "";
  if (!REF.test(r))
    throw coded.invalidArgument(
      "ai_refid_is_required_1_64_letters_digits",
      "refId is required (1–64 letters, digits, _ or -)",
    );
  return r;
}

export const unmetered = (refId: string): VideoReservationWire => ({
  metered: false,
  refId,
  status: "unmetered",
  videos: 0,
  planVideos: 0,
  topUpVideos: 0,
  changed: false,
});

export function auditRowOf(r: UsageRow) {
  return {
    refId: r.ref_id,
    minutes: Number(r.minutes),
    videos: Number(r.videos),
    planVideos: Number(r.plan_videos),
    topUpVideos: Number(r.top_up_videos),
  };
}

export function wireOf(r: UsageRow, changed: boolean): VideoReservationWire {
  return {
    metered: true,
    refId: r.ref_id,
    status: r.status as VideoReservationStatus,
    videos: Number(r.videos),
    planVideos: Number(r.plan_videos),
    topUpVideos: Number(r.top_up_videos),
    changed,
  };
}

/** The academy's row for one job, if any. */
export async function findUsage(em: EntityManager, refId: string): Promise<UsageRow | null> {
  const rows = await em.execute<UsageRow[]>(
    `SELECT ${USAGE_COLUMNS} FROM video_usage WHERE ref_id = ?`,
    [refId],
  );
  return rows[0] ?? null;
}

/** Serialise every video decision of one academy in one month (a transaction-scoped lock). */
export const lockVideoPeriod = (em: EntityManager, tenantId: string, at: Date) =>
  em.execute("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", [
    `ai-video:${tenantId}:${aiCreditMonth(at)}`,
  ]);

/** Videos counted this month (reserved or settled), and the part the plan paid. */
export async function videosThisMonth(
  em: EntityManager,
  at = new Date(),
): Promise<{ used: number; planUsed: number; reserved: number }> {
  const rows = await em.execute<
    { used: string | number; plan_used: string | number; reserved: string | number }[]
  >(
    `SELECT COALESCE(SUM(videos), 0) AS used,
            COALESCE(SUM(plan_videos), 0) AS plan_used,
            COALESCE(SUM(videos) FILTER (WHERE status = 'reserved'), 0) AS reserved
       FROM video_usage WHERE created_at >= ? AND status <> 'released'`,
    [aiCreditPeriodStart(at)],
  );
  return {
    used: Number(rows[0]?.used ?? 0),
    planUsed: Number(rows[0]?.plan_used ?? 0),
    reserved: Number(rows[0]?.reserved ?? 0),
  };
}

/** Mark a reserved row released; answers the row when it changed. */
export async function releaseUsage(
  em: EntityManager,
  refId: string,
  reason: string,
  at: Date,
): Promise<UsageRow | null> {
  const rows = await em.execute<UsageRow[]>(
    `UPDATE video_usage SET status = 'released', release_reason = ?, released_at = ?
      WHERE ref_id = ? AND status = 'reserved' RETURNING ${USAGE_COLUMNS}`,
    [reason, at, refId],
  );
  return rows[0] ?? null;
}

/** Mark a reserved row settled; answers the row when it changed. */
export async function settleUsage(
  em: EntityManager,
  refId: string,
  at: Date,
): Promise<UsageRow | null> {
  const rows = await em.execute<UsageRow[]>(
    `UPDATE video_usage SET status = 'settled', settled_at = ?
      WHERE ref_id = ? AND status = 'reserved' RETURNING ${USAGE_COLUMNS}`,
    [at, refId],
  );
  return rows[0] ?? null;
}

/**
 * How long a reservation may stay `reserved`. A job is accepted, run and settled or released well
 * inside this; one still reserved after it was lost by the video service, so it is given back
 * (`failed`) instead of holding the month's videos and the academy's paid pack videos.
 */
export const VIDEO_RESERVATION_TTL_MS = 48 * 60 * 60 * 1000;
