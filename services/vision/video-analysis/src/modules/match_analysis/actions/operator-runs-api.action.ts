// Academorix file contract:
// Purpose: the operator's read of video runs across academies (how many, of which kind, how they ended, how much GPU or CPU time and how many footage minutes, priced only at the rates an operator set), served to the Ops app by support.
// Boundary: platform operators only (roster flag and a second factor, never inside a support session); counts, runner words, stable error codes and GPU seconds; no athlete, no video, no name of a person.
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { toPublicId } from "@academorix/db";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { getAuthData } from "~encore/auth";
import { ai, settings, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { coded, guard } from "#lib/errors";
import { OPERATOR_FACTOR_REQUIRED, operatorFactorSatisfied } from "#lib/support-access";
import { VideoJobRow } from "../../../database/entities/entities";
import {
  VIDEO_GPU_MICROS_PER_HOUR,
  VIDEO_GPU_MONTHLY_BUDGET_MICROS,
} from "../services/batch-config.service";
import {
  CLOUDRUN_RATE_KEY,
  cloudRunRateOf,
  footageAmountMinor,
  FOOTAGE_PRICE_KEY,
  footagePriceOf,
} from "../../video_analysis/functions/metering-rules.function";
import {
  academyRow,
  addKindTotals,
  monthOf,
  monthStart,
  perDaySeries,
  pricedSpendMicros,
  runCostMicros,
  tallyFailures,
} from "../functions/operator-runs-rules.function";
import { getOrm } from "../../../database/orm";
import { inTenant } from "../services/pipeline.service";
import type {
  VideoOperatorRunsWire,
  VideoRunFailureWire,
  VideoRunsAcademyWire,
  VideoRunsKindWire,
  VideoRunsRatesWire,
  VideoRunWire,
} from "../functions/operator-runs-wire.function";

/*
 * Operator view of runs (lead's queue, step 2; Ops board OpsVideoRuns). Internal, like
 * `ai.aiOperatorSpend`: support serves it as `GET /support/operator/video/runs` because a
 * tenant-data service answers an operator `not_found` outside a support session. Each academy's
 * `video_jobs` are read inside `withTenant` (known tenants only); nothing is written.
 */

const RECENT_RUNS = 50;
const DEFAULT_DAYS = 30;
const MAX_DAYS = 90;

/** A platform operator with a second factor, outside a support session (also the sample purge). */
export function operatorOnly(): void {
  const a = getAuthData() as AuthData | null;
  if (!a?.operator || a.actingFor)
    throw coded.permissionDenied("ai_platform_operators_only", "platform operators only");
  if (!operatorFactorSatisfied(a))
    throw coded.permissionDenied("ai_operator_factor_required", OPERATOR_FACTOR_REQUIRED);
}

/**
 * The two operator-set rates (platform settings with no default): the price of a footage minute
 * and the CPU job's hourly rate. Unreadable or unset, each is null and nothing is estimated.
 */
async function meteringRates(): Promise<VideoRunsRatesWire> {
  try {
    const { values } = await settings.platformValues({
      keys: [FOOTAGE_PRICE_KEY, CLOUDRUN_RATE_KEY],
    });
    return {
      footagePrice: footagePriceOf(values[FOOTAGE_PRICE_KEY]),
      cloudRunMicrosPerHour: cloudRunRateOf(values[CLOUDRUN_RATE_KEY]),
    };
  } catch (e) {
    warn("video: metering rates unreadable, nothing priced", {
      error: e instanceof Error ? e.message.slice(0, 120) : "unknown",
    });
    return { footagePrice: null, cloudRunMicrosPerHour: null };
  }
}

/** Every academy video-analysis has rows for (`known_tenants`). */
export async function knownTenants(): Promise<string[]> {
  const orm = await getOrm();
  // guard-queries: global known_tenants lists every academy (ids only); each academy is then read inside withTenant.
  const rows = await orm.em
    .fork()
    .getConnection()
    .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

export const videoOperatorRuns = api(
  { expose: false, auth: true, method: "POST", path: "/internal/video/operator-runs" },
  async (req: { days?: number }): Promise<VideoOperatorRunsWire> =>
    guard(async () => {
      operatorOnly();
      const days = Math.min(
        MAX_DAYS,
        Math.max(1, Math.trunc(Number(req.days ?? DEFAULT_DAYS)) || DEFAULT_DAYS),
      );
      const since = new Date(Date.now() - days * 86_400_000);
      const rates = await meteringRates();
      const academies: VideoRunsAcademyWire[] = [];
      const kinds = new Map<string, VideoRunsKindWire>();
      let monthMinutes = 0;
      const failures = new Map<string, number>();
      const recent: VideoRunWire[] = [];
      const now = new Date();
      const monthSeconds: { runner: string; gpu_seconds: string }[] = [];
      const perDay = new Map<string, number>();
      for (const tenantId of await knownTenants()) {
        // Counted in SQL (RLS scopes it to this academy), so a busy academy is never loaded whole;
        // only its newest runs come back as rows.
        const { groups, latest, month, days14 } = await inTenant(tenantId, async (em) => ({
          // This UTC month's seconds per runner (priced ones only make the spend), and the runs of
          // each of the last 14 days (the month card).
          month: await em.execute<
            { runner: string; gpu_seconds: string; footage_minutes: string }[]
          >(
            `SELECT runner, COALESCE(SUM(gpu_seconds), 0)::text AS gpu_seconds,
                    COALESCE(SUM(footage_minutes), 0)::text AS footage_minutes FROM video_jobs
               WHERE created_at >= ? AND runner <> 'fake' GROUP BY runner`,
            [monthStart(now)],
          ),
          days14: await em.execute<{ day: string; runs: string }[]>(
            `SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, COUNT(*)::text AS runs
               FROM video_jobs WHERE created_at >= ? GROUP BY 1`,
            [new Date(now.getTime() - 14 * 86_400_000)],
          ),
          groups: await em.execute<
            {
              status: string;
              runner: string;
              error_code: string | null;
              runs: string;
              gpu_seconds: string;
              credits: string;
              kind: string;
              footage_minutes: string;
            }[]
          >(
            `SELECT status, runner, error_code, kind, COUNT(*)::text AS runs,
                    COALESCE(SUM(gpu_seconds), 0)::text AS gpu_seconds,
                    COALESCE(SUM(credits), 0)::text AS credits,
                    COALESCE(SUM(footage_minutes), 0)::text AS footage_minutes
               FROM video_jobs WHERE created_at >= ? GROUP BY status, runner, error_code, kind`,
            [since],
          ),
          latest: await em.find(
            VideoJobRow,
            { createdAt: { $gte: since } },
            { orderBy: { createdAt: "desc" }, limit: RECENT_RUNS },
          ),
        }));
        monthSeconds.push(...month);
        monthMinutes += month.reduce((n, r) => n + Number(r.footage_minutes), 0);
        for (const d of days14) perDay.set(d.day, (perDay.get(d.day) ?? 0) + Number(d.runs));
        const row = academyRow(tenantId, groups, VIDEO_GPU_MICROS_PER_HOUR, rates);
        if (!row) continue;
        academies.push(row);
        addKindTotals(kinds, groups);
        tallyFailures(failures, groups);
        for (const j of latest)
          recent.push({
            jobId: j.id as string,
            tenantId,
            name: "",
            runner: j.runner,
            kind: j.kind,
            footageMinutes: j.footageMinutes ?? 0,
            status: j.status,
            errorCode: j.status === "failed" ? (j.errorCode ?? null) : null,
            attempts: j.attempts ?? 0,
            gpuSeconds: j.gpuSeconds ?? 0,
            // The fake runner holds no machine: no cost. The CPU job without a rate set: null.
            estimatedCostMicros: runCostMicros(
              j.runner,
              j.gpuSeconds ?? 0,
              VIDEO_GPU_MICROS_PER_HOUR,
              rates.cloudRunMicrosPerHour,
            ),
            createdAt: j.createdAt.toISOString(),
            finishedAt: j.finishedAt?.toISOString() ?? null,
          });
      }
      recent.sort((x, y) => y.createdAt.localeCompare(x.createdAt));
      const top = recent.slice(0, RECENT_RUNS);
      const ids = [
        ...new Set([...academies.map((r) => r.tenantId), ...top.map((r) => r.tenantId)]),
      ];
      const names = new Map<string, string>();
      for (let i = 0; i < ids.length; i += 200) {
        const { tenants } = await tenancy
          .tenantSummaries({ ids: ids.slice(i, i + 200) })
          .catch(() => ({ tenants: [] as { id: string; name: string }[] }));
        for (const s of tenants) names.set(s.id, s.name);
      }
      for (const r of academies) r.name = names.get(r.tenantId) ?? "";
      for (const r of top) r.name = names.get(r.tenantId) ?? "";
      academies.sort((x, y) => y.gpuSeconds - x.gpuSeconds || y.runs - x.runs);
      // Footage hours per academy this month (ai re-checks the operator); the runs stand without it.
      const footage = await ai.aiVideoFootageOperator().catch(() => null);
      const failureList: VideoRunFailureWire[] = [...failures]
        .map(([errorCode, count]) => ({ errorCode, count }))
        .sort((x, y) => y.count - x.count);
      return {
        days,
        month: {
          month: monthOf(now),
          spendMicros: pricedSpendMicros(
            monthSeconds,
            VIDEO_GPU_MICROS_PER_HOUR,
            rates.cloudRunMicrosPerHour,
          ),
          budgetMicros: VIDEO_GPU_MONTHLY_BUDGET_MICROS,
          perDay: perDaySeries(perDay, now),
          footageMinutes: monthMinutes,
          footageAmountMinor: footageAmountMinor(monthMinutes, rates.footagePrice),
        },
        academies,
        kinds: [...kinds.values()].sort((x, y) => y.runs - x.runs),
        rates,
        failures: failureList,
        recent: top,
        footage,
      };
    }),
);
