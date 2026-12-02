import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import {
  aiCreditMonth,
  aiCreditResetsAt,
  MAX_VIDEO_MINUTES,
  VIDEO_MINUTES_PER_UNIT,
  videoUnitsFor,
} from "@academorix/domain";
import { api } from "encore.dev/api";
import { error as logError } from "encore.dev/log";
import { randomUUID } from "node:crypto";
import { getAuthData } from "~encore/auth";
import { settings, tenancy } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { authAs } from "#lib/synthetic-auth";
import { OPERATOR_FACTOR_REQUIRED, operatorFactorSatisfied } from "#lib/support-access";
import { getOrm } from "../../../database/orm";
import { resetDay } from "../../../../../../platform/ai/src/modules/credits/functions/credits.function";
import { usageCutoff } from "../../../../../../platform/ai/src/modules/ai/functions/usage-fold.function";
import { videoUsageCarved } from "../functions/carve-flag.function";
import { ensureUsageCopied, noteTenant } from "../functions/usage-copy.function";
import { alertVideoPool, auditVideo, auditVideoSystem } from "../functions/usage-notices.function";
import { packsLeftFor, refundPacksFor, spendPacksFor } from "../functions/usage-packs.function";
import {
  academyVideoCap,
  planAndContractOf,
  planVideos,
  videoMeteringOn,
} from "../functions/usage-policy.function";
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
import {
  auditRowOf,
  findUsage,
  lockVideoPeriod,
  releaseUsage,
  settleUsage,
  unmetered,
  USAGE_COLUMNS,
  usageRefOf,
  VIDEO_RELEASE_REASONS,
  VIDEO_RESERVATION_TTL_MS,
  videosThisMonth,
  wireOf,
  type UsageRow,
  type VideoReservationWire,
} from "../functions/video-usage.function";

/*
 * The Video Analytics usage ledger (owner decision 2026-11-12, AI-OWNER-DECISIONS item 7), carved
 * out of platform/ai (ACA-2797). Internal only; the tenant comes from AuthData, never the request.
 *
 *   POST /internal/video-allowance/usage/reserve   a job is accepted: under the (tenant, month,
 *        video) lock, the academy's own cap → the plan's videos → purchased packs; refused with
 *        `resource_exhausted` (`ai_video_allowance_paused`). Idempotent per job (`refId`).
 *   POST /internal/video-allowance/usage/settle    the job finished: its videos stay spent.
 *   POST /internal/video-allowance/usage/release   the job failed or was cancelled: its videos no
 *        longer count and pack videos go back to their packs. Idempotent.
 *   POST /internal/video-allowance/usage/month     this month's figures for ai's `GET /ai/allowances`.
 *   POST /internal/video-allowance/usage/operator-footage   the Ops "close to footage hours" view.
 *   POST /internal/video-allowance/usage/expire    (cron, hourly) give back lost reservations.
 *   POST /internal/video-allowance/usage/retention (cron, daily) delete rows past the period.
 *
 * Their one-release aliases are ai's `/internal/ai/video/*` (deprecation log); callers keep the
 * old names until the follow-up. With `carve.ai_video_usage.enabled` off (the default everywhere)
 * each answers `failed_precondition` and writes nothing, and the crons do nothing: ai still owns
 * the ledger. The error codes callers handle stay ai's (`ai_video_allowance_paused` …).
 */

type Tenant = ReturnType<typeof tenantCaller>;

export const USAGE_CARVE_OFF = "the Video Analytics usage still runs in ai";
export const VIDEO_SETTLED_ALREADY = "This video job finished: its videos can't be given back";
export const VIDEO_RELEASED_ALREADY = "This video job's videos were given back";

/** The caller's academy, once the carve is on and its rows were copied from ai. */
async function carvedCaller(): Promise<Tenant> {
  const a = tenantCaller();
  if (!(await videoUsageCarved()))
    throw coded.failedPrecondition("video_allowance_usage_carve_off", USAGE_CARVE_OFF);
  await ensureUsageCopied(a);
  return a;
}

export interface ReserveVideoUsageRequest {
  /** The video job (1–64 letters, digits, `_` or `-`). */
  refId: string;
  /** The footage's minutes, more than 0 and at most MAX_VIDEO_MINUTES. */
  minutes: number;
}

/** Internal (video-analysis, through ai's alias for one release): reserve one job's videos. */
export const reserveVideoUsage = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/video-allowance/usage/reserve",
    tags: ["writes-as-caller"],
  },
  async (req: ReserveVideoUsageRequest): Promise<VideoReservationWire> =>
    guard(async () => {
      const refId = usageRefOf(req.refId);
      if (!Number.isFinite(req.minutes) || req.minutes <= 0 || req.minutes > MAX_VIDEO_MINUTES)
        throw coded.invalidArgument(
          "ai_minutes_must_be_more_than_0_and",
          `minutes must be more than 0 and at most ${MAX_VIDEO_MINUTES}`,
        );
      const minutes = Math.ceil(req.minutes);
      const a = await carvedCaller();
      const orm = await getOrm();
      // A retry of a job reserved before answers the first reservation, whatever the flag says.
      const prior = await withTenant(orm, a, (em) => findUsage(em, refId));
      if (prior) return wireOf(prior, false);
      if (!(await videoMeteringOn())) return unmetered(refId);

      const videos = videoUnitsFor(minutes);
      const allowance = await planVideos();
      const academyCap = await academyVideoCap(a.tenantID);
      const left = await packsLeftFor(a);
      const now = new Date();
      const out = await withTenant(orm, a, async (em) => {
        await lockVideoPeriod(em, a.tenantID, now);
        await noteTenant(em);
        const again = await findUsage(em, refId);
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
        const rows = await em.execute<UsageRow[]>(
          `INSERT INTO video_usage
             (id, tenant_id, user_id, ref_id, minutes, videos, plan_videos, top_up_videos, status,
              created_at)
           VALUES (?::uuid, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?::uuid,
                   ?, ?, ?, ?, ?, 'reserved', ?)
           RETURNING ${USAGE_COLUMNS}`,
          [
            randomUUID(),
            fromPublicId("user", a.userID),
            refId,
            minutes,
            videos,
            g.planVideos,
            g.topUpVideos,
            now,
          ],
        );
        const row = rows[0];
        if (!row) throw new Error("video usage row not written");
        return { row, changed: true };
      });
      if (!out.changed) return wireOf(out.row, false);
      const row = out.row;
      // Pack videos are spent after the row exists; a race that leaves the job unpaid gives the
      // reservation back (and any pack videos it did take) and refuses the job.
      const topUp = Number(row.top_up_videos);
      if (topUp > 0) {
        const spent = await spendPacksFor(a, refId, topUp);
        if (spent < topUp) {
          await withTenant(orm, a, (em) => releaseUsage(em, refId, "unpaid", new Date()));
          await refundPacksFor(a, refId);
          throw coded.resourceExhausted(
            "ai_video_allowance_paused",
            videoPauseMessage("allowance", resetDay(aiCreditResetsAt(now))),
          );
        }
      }
      await auditVideo(a, "video_allowance.reserved", auditRowOf(row));
      await alertVideoPool(
        a,
        videoAlertLimit(academyCap, allowance),
        async (em, at) => (await videosThisMonth(em, at)).used,
      );
      return wireOf(row, true);
    }),
);

/** Internal (video-analysis, through ai's alias): the job finished; its videos stay spent. */
export const settleVideoUsage = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/video-allowance/usage/settle",
    tags: ["writes-as-caller"],
  },
  async (req: { refId: string }): Promise<VideoReservationWire> =>
    guard(async () => {
      const refId = usageRefOf(req.refId);
      const a = await carvedCaller();
      const r = await withTenant(await getOrm(), a, async (em) => {
        const row = await findUsage(em, refId);
        if (!row) return null;
        if (row.status === "released")
          throw coded.failedPrecondition("ai_video_released_already", VIDEO_RELEASED_ALREADY);
        if (row.status === "settled") return { row, changed: false };
        const done = await settleUsage(em, refId, new Date());
        return done ? { row: done, changed: true } : { row, changed: false };
      });
      if (r) return wireOf(r.row, r.changed);
      if (!(await videoMeteringOn())) return unmetered(refId);
      throw coded.notFound(
        "ai_no_video_reservation_for_this_job",
        "no video reservation for this job",
      );
    }),
);

/** Internal (video-analysis, through ai's alias): the job failed or was cancelled. */
export const releaseVideoUsage = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/video-allowance/usage/release",
    tags: ["writes-as-caller"],
  },
  async (req: { refId: string; reason: string }): Promise<VideoReservationWire> =>
    guard(async () => {
      const refId = usageRefOf(req.refId);
      if (!(VIDEO_RELEASE_REASONS as readonly string[]).includes(req.reason))
        throw coded.invalidArgument(
          "ai_reason_must_be_failed_or_cancelled",
          "reason must be failed or cancelled",
        );
      const a = await carvedCaller();
      const r = await withTenant(await getOrm(), a, async (em) => {
        const row = await findUsage(em, refId);
        if (!row) return null;
        if (row.status === "settled")
          throw coded.failedPrecondition("ai_video_settled_already", VIDEO_SETTLED_ALREADY);
        if (row.status === "released") return { row, changed: false };
        const done = await releaseUsage(em, refId, req.reason, new Date());
        return done ? { row: done, changed: true } : { row, changed: false };
      });
      if (!r) {
        if (!(await videoMeteringOn())) return unmetered(refId);
        throw coded.notFound(
          "ai_no_video_reservation_for_this_job",
          "no video reservation for this job",
        );
      }
      // Pack videos go back to their packs (each job is refunded once there, so a retry is safe).
      if (Number(r.row.top_up_videos) > 0) await refundPacksFor(a, refId);
      if (r.changed) await auditVideo(a, "video_allowance.released", auditRowOf(r.row), req.reason);
      return wireOf(r.row, r.changed);
    }),
);

export interface VideoUsageMonth {
  /** Videos counted this month (reserved or settled). */
  used: number;
  /** Of `used`, the part the plan paid. */
  planUsed: number;
  /** Of `used`, videos of jobs still running. */
  reserved: number;
  /** The plan's videos a month (after any contract figure). */
  allowance: number;
  /** The academy's own cap (null = none). */
  academyCap: number | null;
  /** Purchased videos left. */
  packsLeft: number;
}

/** Internal (ai's `GET /ai/allowances`): this month's videos and the limits. Nothing is written. */
export const videoUsageMonth = api(
  { expose: false, auth: true, method: "POST", path: "/internal/video-allowance/usage/month" },
  async (): Promise<VideoUsageMonth> =>
    guard(async () => {
      const a = await carvedCaller();
      const allowance = await planVideos();
      const academyCap = await academyVideoCap(a.tenantID);
      const packsLeft = await packsLeftFor(a);
      const sums = await withTenant(await getOrm(), a, (em) => videosThisMonth(em));
      return { ...sums, allowance, academyCap, packsLeft };
    }),
);

/** Every academy that holds usage rows here (ids only; each is then read inside withTenant). */
async function usageTenants(): Promise<string[]> {
  const orm = await getOrm();
  return (
    // guard-queries: global video_usage_tenants lists the academies with usage here (ids only); each academy is then read inside withTenant.
    (
      await orm.em
        .fork()
        .getConnection()
        .execute<{ tenant_id: string }[]>(
          "SELECT tenant_id::text AS tenant_id FROM video_usage_tenants",
        )
    ).map((r) => toPublicId("tenant", r.tenant_id))
  );
}

/**
 * Give back one academy's reservations older than the TTL: released as `failed`, pack videos
 * refunded (each job once), audited by the `system` actor. Returns how many were given back.
 */
export async function expireVideoUsage(tenantID: string, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - VIDEO_RESERVATION_TTL_MS);
  const expired = await withTenant(await getOrm(), { tenantID }, (em) =>
    em.execute<UsageRow[]>(
      `UPDATE video_usage SET status = 'released', release_reason = 'failed', released_at = ?
        WHERE status = 'reserved' AND created_at < ?
        RETURNING ${USAGE_COLUMNS}`,
      [now, cutoff],
    ),
  );
  if (!expired.length) return 0;
  // The packs refund as this academy (AuthData the server builds from the row's tenant).
  const a: Tenant = { ...authAs({ tenantID, name: "Video Analytics" }), tenantID };
  for (const r of expired) {
    const row = auditRowOf(r);
    if (row.topUpVideos > 0) await refundPacksFor(a, row.refId);
    await auditVideoSystem(tenantID, row, "expired").catch(() => undefined);
  }
  return expired.length;
}

/** Internal (cron, hourly): give back every academy's reservations older than the TTL. */
export const expireVideoUsageAll = api(
  { expose: false, method: "POST", path: "/internal/video-allowance/usage/expire" },
  async (): Promise<{ tenants: number; released: number }> => {
    const out = { tenants: 0, released: 0 };
    if (!(await videoUsageCarved())) return out;
    for (const tenantID of await usageTenants()) {
      try {
        const n = await expireVideoUsage(tenantID);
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

const RETENTION_SETTING = "retention.ai.usageMonths";
const RETENTION_DEFAULT_MONTHS = 13;

/**
 * Internal (cron, daily): delete each academy's job rows past its `retention.ai.usageMonths`
 * (13 by default, never fewer), the period ai keeps them for (DPIA C7). An academy whose period
 * can't be read keeps its rows until the next run. Runs whatever the flag says: rows copied here
 * are kept no longer than ai would have kept them.
 */
export const purgeVideoUsageDaily = api(
  { expose: false, method: "POST", path: "/internal/video-allowance/usage/retention" },
  async (): Promise<{ tenants: number; deleted: number }> => {
    const now = new Date();
    const ids = await usageTenants();
    const out = { tenants: 0, deleted: 0 };
    for (let i = 0; i < ids.length; i += 50) {
      const batch = ids.slice(i, i + 50);
      let values: { tenants: { tenantId: string; values: Record<string, unknown> }[] };
      try {
        values = await settings.tenantValues({ tenantIds: batch, keys: [RETENTION_SETTING] });
      } catch (e) {
        logError("video usage retention could not read the retention setting", {
          tenants: batch.length,
          error: e instanceof Error ? e.message : "unknown",
        });
        continue;
      }
      const months = new Map(
        values.tenants.map((t) => [t.tenantId, Number(t.values[RETENTION_SETTING])]),
      );
      for (const tenantID of batch) {
        const m = months.get(tenantID);
        const cutoff = usageCutoff(now, Number.isFinite(m) ? m! : RETENTION_DEFAULT_MONTHS);
        try {
          const rows = await withTenant(await getOrm(), { tenantID }, (em) =>
            em.execute<{ id: string }[]>(
              `DELETE FROM video_usage WHERE created_at < ? RETURNING id`,
              [cutoff],
            ),
          );
          out.deleted += rows.length;
          out.tenants++;
        } catch (e) {
          logError("video usage retention failed for a tenant", {
            tenant: tenantID,
            error: e instanceof Error ? e.message : "unknown",
          });
        }
      }
    }
    return out;
  },
);

// --- operator: footage hours per academy (V21 / VD-3, ACA-857) ------------------------------

function videoOperatorOnly(): void {
  const a = getAuthData();
  if (!a?.operator || a.actingFor)
    throw coded.permissionDenied("ai_platform_operators_only", "platform operators only");
  if (!operatorFactorSatisfied(a))
    throw coded.permissionDenied("ai_operator_factor_required", OPERATOR_FACTOR_REQUIRED);
}

/** The academy's unexpired pack videos, read as that academy (0 when they can't be read). */
async function packsLeftOf(tenantID: string): Promise<number> {
  return packsLeftFor({ ...authAs({ tenantID, name: "Video Analytics" }), tenantID });
}

/**
 * Internal; platform operators only (roster flag + second factor; never inside a support
 * session). For each academy whose rows are here and that used Video Analytics this month: its
 * videos against the plan's (raised by any contract figure) and the pack videos it holds, close
 * from 80%. ai's alias adds the academies whose rows are still in ai. Counts only; nothing is
 * written. Refused with the carve off.
 */
export const videoUsageFootageOperator = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/video-allowance/usage/operator-footage",
  },
  async (): Promise<VideoFootageWire> =>
    guard(async () => {
      videoOperatorOnly();
      if (!(await videoUsageCarved()))
        throw coded.failedPrecondition("video_allowance_usage_carve_off", USAGE_CARVE_OFF);
      const now = new Date();
      const orm = await getOrm();
      const academies: VideoFootageAcademyWire[] = [];
      for (const tenantId of await usageTenants()) {
        try {
          const sums = await withTenant(orm, { tenantID: tenantId }, (em) =>
            videosThisMonth(em, now),
          );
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
          .catch(() => ({ tenants: [] as { id: string; name: string }[] }));
        for (const s of tenants) names.set(s.id, s.name);
      }
      for (const r of academies) r.name = names.get(r.tenantId) ?? "";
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
