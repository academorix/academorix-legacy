import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import {
  aiCreditMonth,
  aiCreditPeriodStart,
  aiCreditResetsAt,
  MAX_VIDEO_MINUTES,
  VIDEO_MINUTES_PER_UNIT,
  videoAnalysisAllowance,
  videoUnitsFor,
  withContractAllowance,
} from "@academorix/domain";
import type { InferEntity } from "@mikro-orm/core";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { error as logError, warn } from "encore.dev/log";
import { randomUUID } from "node:crypto";
import { getAuthData } from "~encore/auth";
import { config, tenancy, video_allowance } from "~encore/clients";
import { flags } from "../functions/flag-reads.function";
import { logDeprecatedUsageAlias, videoUsageCarved } from "../functions/video-usage-carve.function";
import {
  packVideosLeft,
  refundPackVideos,
  spendPackVideos,
} from "../functions/video-packs.function";

import type { AuditInput } from "#lib/audit";
import type { AuthData } from "#lib/auth-data";
import { tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { authAs } from "#lib/synthetic-auth";
import {
  OPERATOR_FACTOR_REQUIRED,
  operatorFactorSatisfied,
} from "../../../../../service-kit/support-access";
import { recordAudit, recordSystemAudit } from "../functions/audit-publish.function";
import { resetDay } from "../../credits/functions/credits.function";
import { AiVideoUsageRow } from "../../../database/entities/entities";
import { academyVideoCap, alertPool, videoAllowance } from "../listeners/ledger.listener";
import { getOrm } from "../../../database/orm";
import {
  compareFootage,
  FOOTAGE_CLOSE_PERCENT,
  footageReading,
  videoAlertLimit,
  videoGate,
  videoPauseMessage,
  type VideoFootageAcademyWire,
  type VideoFootageWire,
} from "../functions/video-pool.function";

/*
 * The Video Analytics allowance (owner decision 2026-11-12, AI-OWNER-DECISIONS item 7): a second
 * pool next to the Sidekick credits, metered in videos (one video = up to 120 minutes of footage;
 * longer counts ceil(minutes / 120)). The video service calls these as the person who started the
 * job; the tenant comes from AuthData only, never from the request.
 *
 *   ai.reserveVideo   POST /internal/ai/video/reserve   when a job is accepted: under the
 *                     (tenant, month, video) lock, the academy's own cap → the plan's videos →
 *                     purchased packs (oldest-expiring first, tenancy); refused with
 *                     `resource_exhausted` and who can add videos. Idempotent per job (`refId`).
 *   ai.settleVideo    POST /internal/ai/video/settle    the job finished: the videos stay spent.
 *   ai.releaseVideo   POST /internal/ai/video/release   the job failed or was cancelled: the
 *                     videos no longer count, and pack videos go back to their packs. Idempotent.
 *
 * While `ai.video.allowance` is off (the default everywhere) a reserve writes nothing and answers
 * `metered: false`, so the caller keeps its previous behaviour; a settle or release of a job that
 * was never reserved answers the same. A reservation made while the flag was on is still settled
 * or given back after it is switched off. A reservation neither settled nor released within
 * `VIDEO_RESERVATION_TTL_MS` (the video service lost the job) is given back as `failed` by the
 * hourly `ai-video-reservation-expiry` job, pack videos included. 80% / 100% alerts go to owners and admins for this pool
 * on its own (`ai_credit_alerts.pool = 'video'`), numbers only.
 *
 * Carve (ACA-2797): the ledger moves to services/vision/video-allowance (`video_usage`), behind
 * `carve.ai_video_usage.enabled` (global, off everywhere). Off: everything here runs as above. On:
 * reserve / settle / release / the operator's footage view are one-release aliases of
 * `video-allowance.*Usage` (deprecation log), `videoMonth` reads there, `ai.exportVideoUsage`
 * hands each academy's rows over once (stamping `carved_at`), and the hourly expiry here gives
 * back only rows that were never handed over.
 */

type Tenant = AuthData & { tenantID: string };

export type VideoReservationStatus = "reserved" | "settled" | "released" | "unmetered";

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

/** Releasing reasons the video service may give (`unpaid` is the pool's own, after a race). */
export const VIDEO_RELEASE_REASONS = ["failed", "cancelled"] as const;
export type VideoReleaseReason = (typeof VIDEO_RELEASE_REASONS)[number];

export const VIDEO_SETTLED_ALREADY = "This video job finished: its videos can't be given back";
export const VIDEO_RELEASED_ALREADY = "This video job's videos were given back";

const REF = /^[A-Za-z0-9_-]{1,64}$/;

function refOf(ref: unknown): string {
  const r = typeof ref === "string" ? ref.trim() : "";
  if (!REF.test(r))
    throw coded.invalidArgument(
      "ai_refid_is_required_1_64_letters_digits",
      "refId is required (1–64 letters, digits, _ or -)",
    );
  return r;
}

/** Video Analytics metering (`ai.video.allowance`), read as the caller (the academy's layer). */
export async function videoAllowanceOn(): Promise<boolean> {
  return (await flags.capabilityFlag({ key: "ai.video.allowance" })).on;
}

const unmetered = (refId: string): VideoReservationWire => ({
  metered: false,
  refId,
  status: "unmetered",
  videos: 0,
  planVideos: 0,
  topUpVideos: 0,
  changed: false,
});

function wireOf(r: InferEntity<typeof AiVideoUsageRow>, changed: boolean): VideoReservationWire {
  return {
    metered: true,
    refId: r.refId,
    status: r.status as VideoReservationStatus,
    videos: r.videos,
    planVideos: r.planVideos,
    topUpVideos: r.topUpVideos,
    changed,
  };
}

const lockVideoPeriod = (em: EntityManager, tenantId: string, at: Date) =>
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
       FROM ai_video_usage WHERE created_at >= ? AND status <> 'released'`,
    [aiCreditPeriodStart(at)],
  );
  return {
    used: Number(rows[0]?.used ?? 0),
    planUsed: Number(rows[0]?.plan_used ?? 0),
    reserved: Number(rows[0]?.reserved ?? 0),
  };
}

async function packsLeft(): Promise<number> {
  try {
    return await packVideosLeft();
  } catch {
    return 0;
  }
}

const rootOf = (a: AuthData) => a.grantedPaths[0]?.split(".")[0] ?? "academy";

type VideoAuditRow = {
  refId: string;
  minutes: number;
  videos: number;
  planVideos: number;
  topUpVideos: number;
};

function videoAudit(
  tenantId: string,
  scopePath: string,
  action: "video_allowance.reserved" | "video_allowance.released",
  r: VideoAuditRow,
  reason?: string,
): AuditInput {
  return {
    action,
    scopePath,
    target: { type: "settings", id: `${tenantId}:video_allowance`, label: "Video Analytics" },
    changes: [
      { field: "refId", after: r.refId, class: "internal" },
      { field: "minutes", after: r.minutes, class: "internal" },
      { field: "videos", after: r.videos, class: "internal" },
      { field: "planVideos", after: r.planVideos, class: "internal" },
      { field: "topUpVideos", after: r.topUpVideos, class: "internal" },
      ...(reason ? [{ field: "reason", after: reason, class: "internal" as const }] : []),
    ],
    dedupeKey: `${action}:${tenantId}:${r.refId}`,
  };
}

async function audit(
  a: Tenant,
  action: "video_allowance.reserved" | "video_allowance.released",
  r: VideoAuditRow,
  reason?: string,
) {
  await recordAudit(a, a.tenantID, videoAudit(a.tenantID, rootOf(a), action, r, reason));
}

/** After a reservation: the 80% / 100% alerts for this pool (best effort, numbers only). */
async function maybeVideoAlert(a: Tenant, academyCap: number | null, allowance: number) {
  await alertPool(a, "video", videoAlertLimit(academyCap, allowance), async (em, now) => {
    return (await videosThisMonth(em, now)).used;
  });
}

/** Give a job's pack videos back to tenancy (idempotent there); a failure is logged. */
async function refundPacks(refId: string) {
  try {
    await refundPackVideos({ refId });
  } catch (e) {
    warn("video pack videos not given back", {
      ref: refId,
      error: e instanceof Error ? e.message : "unknown",
    });
  }
}

/** Mark a reserved row released (inside a tenant transaction); answers whether it changed. */
async function releaseRow(em: EntityManager, refId: string, reason: string, at: Date) {
  const rows = await em.execute<{ id: string }[]>(
    `UPDATE ai_video_usage SET status = 'released', release_reason = ?, released_at = ?
      WHERE ref_id = ? AND status = 'reserved' RETURNING id`,
    [reason, at, refId],
  );
  return rows.length > 0;
}

/**
 * How long a reservation may stay `reserved`. A job is accepted, run and settled or released
 * well inside this; one still reserved after it was lost by the video service, so it is given
 * back (`failed`) instead of holding the month's videos and the academy's paid pack videos.
 */
export const VIDEO_RESERVATION_TTL_MS = 48 * 60 * 60 * 1000;

/**
 * Give back one academy's reservations older than the TTL: released as `failed`, pack videos
 * refunded (tenancy refunds each job once), audited. Returns how many were given back.
 */
export async function expireVideoReservations(
  tenantID: string,
  now = new Date(),
  uncarvedOnly = false,
) {
  const cutoff = new Date(now.getTime() - VIDEO_RESERVATION_TTL_MS);
  // With the carve on, a row handed to video-allowance is expired there (ACA-2797), not here.
  const carvedRows = uncarvedOnly ? " AND carved_at IS NULL" : "";
  const expired = await withTenant(await getOrm(), { tenantID }, (em) =>
    em.execute<
      {
        ref_id: string;
        minutes: number | string;
        videos: number | string;
        plan_videos: number | string;
        top_up_videos: number | string;
      }[]
    >(
      `UPDATE ai_video_usage SET status = 'released', release_reason = 'failed', released_at = ?
        WHERE status = 'reserved' AND created_at < ?${carvedRows}
        RETURNING ref_id, minutes, videos, plan_videos, top_up_videos`,
      [now, cutoff],
    ),
  );
  if (!expired.length) return 0;
  // Tenancy refunds as this academy (AuthData the server builds from the row's tenant).
  const a = authAs({ tenantID, name: "Video Analytics" });
  for (const r of expired) {
    const row = {
      refId: r.ref_id,
      minutes: Number(r.minutes),
      videos: Number(r.videos),
      planVideos: Number(r.plan_videos),
      topUpVideos: Number(r.top_up_videos),
    };
    if (row.topUpVideos > 0) {
      try {
        await refundPackVideos({ refId: row.refId }, { authData: a });
      } catch (e) {
        warn("video pack videos not given back", {
          ref: row.refId,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    }
    await recordSystemAudit(
      tenantID,
      "Video Analytics",
      videoAudit(tenantID, "academy", "video_allowance.released", row, "expired"),
    ).catch(() => undefined);
  }
  return expired.length;
}

/** Internal (cron): give back every academy's reservations older than the TTL. */
export const expireVideoReservationsAll = api(
  { expose: false, method: "POST", path: "/internal/ai/video/expire-reservations" },
  async (): Promise<{ tenants: number; released: number }> => {
    const uncarvedOnly = await videoUsageCarved();
    const orm = await getOrm();
    const ids =
      // guard-queries: global known_tenants lists every academy (ids only); each academy is then read inside withTenant.
      (
        await orm.em
          .fork()
          .getConnection()
          .execute<{ tenant_id: string }[]>(
            "SELECT tenant_id::text AS tenant_id FROM known_tenants",
          )
      ).map((r) => toPublicId("tenant", r.tenant_id));
    const out = { tenants: 0, released: 0 };
    for (const tenantID of ids) {
      try {
        const n = await expireVideoReservations(tenantID, new Date(), uncarvedOnly);
        if (n) out.tenants++;
        out.released += n;
      } catch (e) {
        logError("video reservations could not be expired for a tenant", {
          tenant: tenantID,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    }
    return out;
  },
);

export const reserveVideo = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/ai/video/reserve",
    tags: ["writes-as-caller"],
  },
  async (req: { refId: string; minutes: number }): Promise<VideoReservationWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (await videoUsageCarved()) {
        logDeprecatedUsageAlias({
          alias: "ai.reserveVideo",
          target: "video-allowance.reserveVideoUsage",
        });
        return video_allowance.reserveVideoUsage({ refId: req.refId, minutes: req.minutes });
      }
      const refId = refOf(req.refId);
      if (!Number.isFinite(req.minutes) || req.minutes <= 0 || req.minutes > MAX_VIDEO_MINUTES)
        throw coded.invalidArgument(
          "ai_minutes_must_be_more_than_0_and",
          `minutes must be more than 0 and at most ${MAX_VIDEO_MINUTES}`,
        );
      const minutes = Math.ceil(req.minutes);
      const orm = await getOrm();
      // A retry of a job reserved before answers the first reservation, whatever the flag says.
      const prior = await withTenant(orm, a, (em) => em.findOne(AiVideoUsageRow, { refId }));
      if (prior) return wireOf(prior, false);
      if (!(await videoAllowanceOn())) return unmetered(refId);

      const videos = videoUnitsFor(minutes);
      const [allowance, academyCap, left] = [
        await videoAllowance(),
        await academyVideoCap(a.tenantID),
        await packsLeft(),
      ];
      const now = new Date();
      const out = await withTenant(orm, a, async (em) => {
        await lockVideoPeriod(em, a.tenantID, now);
        // The retention job and the member erasure visit every academy with usage rows.
        await em.execute(
          "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
          [fromPublicId("tenant", a.tenantID)],
        );
        const again = await em.findOne(AiVideoUsageRow, { refId });
        if (again) return { row: again, changed: false };
        const sums = await videosThisMonth(em, now);
        const g = videoGate({
          videos,
          used: sums.used,
          planUsed: sums.planUsed,
          academyCap,
          allowance,
          packsLeft: left,
        });
        if (g.stop)
          throw coded.resourceExhausted(
            "ai_video_allowance_paused",
            videoPauseMessage(g.stop, resetDay(aiCreditResetsAt(now))),
          );
        const row = em.create(AiVideoUsageRow, {
          id: randomUUID(),
          tenantId: a.tenantID,
          userId: a.userID,
          refId,
          minutes,
          videos,
          planVideos: g.planVideos,
          topUpVideos: g.topUpVideos,
          status: "reserved",
          releaseReason: null,
          createdAt: now,
          settledAt: null,
          releasedAt: null,
        });
        await em.flush();
        return { row, changed: true };
      });
      if (!out.changed) return wireOf(out.row, false);
      const row = out.row;
      // Pack videos are spent after the row exists; a race that leaves the job unpaid gives the
      // reservation back (and any pack videos it did take) and refuses the job.
      if (row.topUpVideos > 0) {
        const spent = await spendPackVideos({ refId, count: row.topUpVideos }).catch(() => ({
          spent: 0,
        }));
        if (spent.spent < row.topUpVideos) {
          await withTenant(orm, a, (em) => releaseRow(em, refId, "unpaid", new Date()));
          await refundPacks(refId);
          throw coded.resourceExhausted(
            "ai_video_allowance_paused",
            videoPauseMessage("allowance", resetDay(aiCreditResetsAt(now))),
          );
        }
      }
      await audit(a, "video_allowance.reserved", row);
      await maybeVideoAlert(a, academyCap, allowance);
      return wireOf(row, true);
    }),
);

export const settleVideo = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/ai/video/settle",
    tags: ["writes-as-caller"],
  },
  async (req: { refId: string }): Promise<VideoReservationWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (await videoUsageCarved()) {
        logDeprecatedUsageAlias({
          alias: "ai.settleVideo",
          target: "video-allowance.settleVideoUsage",
        });
        return video_allowance.settleVideoUsage({ refId: req.refId });
      }
      const refId = refOf(req.refId);
      const orm = await getOrm();
      const r = await withTenant(orm, a, async (em) => {
        const row = await em.findOne(AiVideoUsageRow, { refId });
        if (!row) return null;
        if (row.status === "released")
          throw coded.failedPrecondition("ai_video_released_already", VIDEO_RELEASED_ALREADY);
        if (row.status === "settled") return { row, changed: false };
        row.status = "settled";
        row.settledAt = new Date();
        await em.flush();
        return { row, changed: true };
      });
      if (r) return wireOf(r.row, r.changed);
      if (!(await videoAllowanceOn())) return unmetered(refId);
      throw coded.notFound(
        "ai_no_video_reservation_for_this_job",
        "no video reservation for this job",
      );
    }),
);

export const releaseVideo = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/ai/video/release",
    tags: ["writes-as-caller"],
  },
  async (req: { refId: string; reason: string }): Promise<VideoReservationWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (await videoUsageCarved()) {
        logDeprecatedUsageAlias({
          alias: "ai.releaseVideo",
          target: "video-allowance.releaseVideoUsage",
        });
        return video_allowance.releaseVideoUsage({ refId: req.refId, reason: req.reason });
      }
      const refId = refOf(req.refId);
      if (!(VIDEO_RELEASE_REASONS as readonly string[]).includes(req.reason))
        throw coded.invalidArgument(
          "ai_reason_must_be_failed_or_cancelled",
          "reason must be failed or cancelled",
        );
      const orm = await getOrm();
      const r = await withTenant(orm, a, async (em) => {
        const row = await em.findOne(AiVideoUsageRow, { refId });
        if (!row) return null;
        if (row.status === "settled")
          throw coded.failedPrecondition("ai_video_settled_already", VIDEO_SETTLED_ALREADY);
        if (row.status === "released") return { row, changed: false };
        row.status = "released";
        row.releaseReason = req.reason;
        row.releasedAt = new Date();
        await em.flush();
        return { row, changed: true };
      });
      if (!r) {
        if (!(await videoAllowanceOn())) return unmetered(refId);
        throw coded.notFound(
          "ai_no_video_reservation_for_this_job",
          "no video reservation for this job",
        );
      }
      // Pack videos go back to their packs (tenancy refunds each job once, so a retry is safe).
      if (r.row.topUpVideos > 0) await refundPacks(refId);
      if (r.changed) await audit(a, "video_allowance.released", r.row, req.reason);
      return wireOf(r.row, r.changed);
    }),
);

/** For the allowances view: this month's videos and the limits (no row is written). */
export async function videoMonth(a: Tenant): Promise<{
  used: number;
  planUsed: number;
  reserved: number;
  allowance: number;
  academyCap: number | null;
  packsLeft: number;
}> {
  // With the carve on the ledger is video-allowance's (ACA-2797): read the month there.
  if (await videoUsageCarved()) return video_allowance.videoUsageMonth();
  const [allowance, academyCap, left] = [
    await videoAllowance(),
    await academyVideoCap(a.tenantID),
    await packsLeft(),
  ];
  const sums = await withTenant(await getOrm(), a, (em) => videosThisMonth(em));
  return {
    used: sums.used,
    planUsed: sums.planUsed,
    reserved: sums.reserved,
    allowance,
    academyCap,
    packsLeft: left,
  };
}

// --- operator: footage hours per academy (V21 / VD-3, ACA-857) ------------------------------

/** True when the academy's rows were handed to video-allowance (ACA-2797; inside withTenant). */
async function handedOver(em: EntityManager): Promise<boolean> {
  const rows = await em.execute<{ one: number }[]>(
    "SELECT 1 AS one FROM ai_video_usage WHERE carved_at IS NOT NULL LIMIT 1",
  );
  return rows.length > 0;
}

/** The academies' names, or none when tenancy can't answer (the rows keep an empty name). */
type TenantNames = { tenants: { id: string; name: string }[] };

function videoOperatorOnly(): void {
  const a = getAuthData();
  if (!a?.operator || a.actingFor)
    throw coded.permissionDenied("ai_platform_operators_only", "platform operators only");
  if (!operatorFactorSatisfied(a))
    throw coded.permissionDenied("ai_operator_factor_required", OPERATOR_FACTOR_REQUIRED);
}

/**
 * One academy's plan and contract read as that academy (AuthData the server builds from a known
 * tenant, never from the request): the plan's videos a month and an operator's contract figure.
 */
async function planAndContractOf(tenantID: string): Promise<{
  allowance: number;
  contract: boolean;
}> {
  const as = { authData: authAs({ tenantID, name: "Video Analytics" }) };
  const p = await tenancy
    .planLimits(as)
    .catch(() => ({ plan: null, status: null, pinnedVersion: null }));
  const figure = await config
    .capabilityNumber({ key: "ai.video.contractAllowance" }, as)
    .then((r) => r.value)
    .catch(() => 0);
  const plan = videoAnalysisAllowance(p.plan, p.status, p.pinnedVersion);
  const allowance = withContractAllowance(plan, figure) ?? plan;
  return { allowance, contract: allowance > plan };
}

/** The academy's unexpired pack videos, read as that academy (0 when tenancy can't answer). */
async function packsLeftOf(tenantID: string): Promise<number> {
  try {
    const as = { authData: authAs({ tenantID, name: "Video Analytics" }) };
    return await packVideosLeft(as);
  } catch {
    return 0;
  }
}

/**
 * Internal; platform operators only (roster flag + second factor; never inside a support session).
 * The Ops "close to footage hours" view: for each academy that used Video Analytics this month,
 * its videos against the plan's (raised by any contract figure) and the pack videos it holds,
 * close from 80%. Read by video-analysis into the operator's runs view (served by support).
 * Counts only: no member, video or name of a person. Nothing is written.
 */
export const aiVideoFootageOperator = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ai/video/operator-footage" },
  async (): Promise<VideoFootageWire> =>
    guard(async () => {
      videoOperatorOnly();
      const now = new Date();
      const orm = await getOrm();
      // With the carve on (ACA-2797) video-allowance answers for the academies whose rows it holds;
      // this view adds only the academies whose rows were never handed over.
      const carved = await videoUsageCarved();
      let moved: VideoFootageAcademyWire[] = [];
      if (carved) {
        logDeprecatedUsageAlias({
          alias: "ai.aiVideoFootageOperator",
          target: "video-allowance.videoUsageFootageOperator",
        });
        moved = (await video_allowance.videoUsageFootageOperator()).academies;
      }
      const movedIds = new Set(moved.map((r) => r.tenantId));
      const ids =
        // guard-queries: global known_tenants is the platform's academy index, read for the operator's roll-up
        (
          await orm.em
            .fork()
            .getConnection()
            .execute<{ tenant_id: string }[]>(
              "SELECT tenant_id::text AS tenant_id FROM known_tenants",
            )
        ).map((r) => toPublicId("tenant", r.tenant_id));
      const academies: VideoFootageAcademyWire[] = [];
      for (const tenantId of ids) {
        if (movedIds.has(tenantId)) continue;
        try {
          const sums = await withTenant(orm, { tenantID: tenantId }, async (em) => {
            if (carved && (await handedOver(em))) return null;
            return videosThisMonth(em, now);
          });
          if (!sums) continue;
          // An academy that started no video this month is never close: skip its plan reads.
          if (sums.used <= 0) continue;
          const { allowance, contract } = await planAndContractOf(tenantId);
          const left = await packsLeftOf(tenantId);
          const r = footageReading({
            used: sums.used,
            planUsed: sums.planUsed,
            allowance,
            packsLeft: left,
          });
          academies.push({
            tenantId,
            name: "",
            used: sums.used,
            reserved: sums.reserved,
            allowance,
            contract,
            packsLeft: left,
            ...r,
          });
        } catch (e) {
          logError("footage hours could not be read for a tenant", {
            tenant: tenantId,
            error: e instanceof Error ? e.message : "unknown",
          });
        }
      }
      const names = new Map<string, string>();
      for (let i = 0; i < academies.length; i += 200) {
        const { tenants } = await tenancy
          .tenantSummaries({ ids: academies.slice(i, i + 200).map((r) => r.tenantId) })
          .catch((): TenantNames => ({ tenants: [] }));
        for (const s of tenants) names.set(s.id, s.name);
      }
      for (const r of academies) r.name = names.get(r.tenantId) ?? "";
      academies.push(...moved);
      academies.sort(compareFootage);
      return {
        month: aiCreditMonth(now),
        resetsAt: aiCreditResetsAt(now).toISOString(),
        minutesPerVideo: VIDEO_MINUTES_PER_UNIT,
        closePercent: FOOTAGE_CLOSE_PERCENT,
        academies,
      };
    }),
);

// --- carve: hand an academy's rows to video-allowance (ACA-2797) -----------------------------

/** One video job as ai holds it, for the carve's copy (ids and counts only). */
export interface VideoUsageExportJob {
  id: string;
  /** Who started the job, as the raw user uuid the column holds (the copy keeps it as is). */
  userUuid: string;
  refId: string;
  minutes: number;
  videos: number;
  planVideos: number;
  topUpVideos: number;
  /** reserved | settled | released */
  status: string;
  /** failed | cancelled | unpaid (released rows only). */
  releaseReason: string | null;
  createdAt: string;
  settledAt: string | null;
  releasedAt: string | null;
}

/** One Video Analytics 80% / 100% notice already sent (`ai_credit_alerts`, pool 'video'). */
export interface VideoUsageExportAlert {
  id: string;
  /** YYYY-MM (UTC). */
  month: string;
  threshold: number;
  sentAt: string;
}

export interface VideoUsageExport {
  jobs: VideoUsageExportJob[];
  alerts: VideoUsageExportAlert[];
}

const isoOf = (d: Date | string | null): string | null => (d ? new Date(d).toISOString() : null);

/**
 * Internal (video-allowance, ACA-2797): the caller's academy's video jobs and this pool's sent
 * notices, for the carve's copy. Read as the academy (RLS: no other academy's row can come back);
 * stamps `carved_at` on the jobs it hands over. Refused with the carve off, so nothing is handed
 * over (or stamped) before the switch. Ids and counts only.
 */
export const exportVideoUsage = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ai/video/export" },
  async (): Promise<VideoUsageExport> =>
    guard(async () => {
      const a = tenantCaller();
      if (!(await videoUsageCarved()))
        throw coded.failedPrecondition(
          "ai_video_usage_not_carved",
          "the Video Analytics usage still runs in ai",
        );
      return withTenant(await getOrm(), a, async (em) => {
        const jobs = await em.execute<
          {
            id: string;
            user_id: string;
            ref_id: string;
            minutes: number | string;
            videos: number | string;
            plan_videos: number | string;
            top_up_videos: number | string;
            status: string;
            release_reason: string | null;
            created_at: Date | string;
            settled_at: Date | string | null;
            released_at: Date | string | null;
          }[]
        >(
          `UPDATE ai_video_usage SET carved_at = COALESCE(carved_at, now())
           RETURNING id::text AS id, user_id::text AS user_id, ref_id, minutes, videos,
                     plan_videos, top_up_videos, status, release_reason, created_at, settled_at,
                     released_at`,
        );
        const alerts = await em.execute<
          { id: string; month: string; threshold: number | string; sent_at: Date | string }[]
        >(
          `SELECT id::text AS id, month, threshold, sent_at
             FROM ai_credit_alerts WHERE pool = 'video'`,
        );
        return {
          jobs: jobs.map((j) => ({
            id: j.id,
            userUuid: j.user_id,
            refId: j.ref_id,
            minutes: Number(j.minutes),
            videos: Number(j.videos),
            planVideos: Number(j.plan_videos),
            topUpVideos: Number(j.top_up_videos),
            status: j.status,
            releaseReason: j.release_reason,
            createdAt: isoOf(j.created_at) ?? "",
            settledAt: isoOf(j.settled_at),
            releasedAt: isoOf(j.released_at),
          })),
          alerts: alerts.map((r) => ({
            id: r.id,
            month: r.month,
            threshold: Number(r.threshold),
            sentAt: isoOf(r.sent_at) ?? "",
          })),
        };
      });
    }),
);
