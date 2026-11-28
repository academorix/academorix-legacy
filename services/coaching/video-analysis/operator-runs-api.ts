// Academorix file contract:
// Purpose: the operator's read of video analysis runs across academies (how many, how they ended, how much GPU time), served to the Ops app by support.
// Boundary: platform operators only (roster flag and a second factor, never inside a support session); counts, runner words, stable error codes and GPU seconds; no athlete, no video, no name of a person.
// Runtime: encore service (video-analysis)
// Governing contract: docs/adr/0041-video-analysis-pipeline.md

import { toPublicId } from "@academorix/db";
import { api } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import { ai, tenancy } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { coded, guard } from "../../lib/errors";
import { OPERATOR_FACTOR_REQUIRED, operatorFactorSatisfied } from "../../lib/support-access";
import { VideoJobRow } from "./entities";
import { VIDEO_GPU_MICROS_PER_HOUR, VIDEO_GPU_MONTHLY_BUDGET_MICROS } from "./batch-config";
import {
  academyRow,
  estimatedCostMicros,
  monthOf,
  monthStart,
  perDaySeries,
  tallyFailures,
} from "./operator-runs-rules";
import { getOrm } from "./orm";
import { inTenant } from "./pipeline";
import type {
  VideoOperatorRunsWire,
  VideoRunFailureWire,
  VideoRunsAcademyWire,
  VideoRunWire,
} from "./operator-runs-wire";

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

/** Every academy video-analysis has rows for (`known_tenants`). */
export async function knownTenants(): Promise<string[]> {
  const orm = await getOrm();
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
      const academies: VideoRunsAcademyWire[] = [];
      const failures = new Map<string, number>();
      const recent: VideoRunWire[] = [];
      const now = new Date();
      const monthGpuSeconds = { total: 0 };
      const perDay = new Map<string, number>();
      for (const tenantId of await knownTenants()) {
        // Counted in SQL (RLS scopes it to this academy), so a busy academy is never loaded whole;
        // only its newest runs come back as rows.
        const { groups, latest, month, days14 } = await inTenant(tenantId, async (em) => ({
          // This UTC month's GPU seconds, and the runs of each of the last 14 days (the month card).
          month: await em.execute<{ gpu_seconds: string }[]>(
            `SELECT COALESCE(SUM(gpu_seconds), 0)::text AS gpu_seconds FROM video_jobs
               WHERE created_at >= ? AND runner <> 'fake'`,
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
            }[]
          >(
            `SELECT status, runner, error_code, COUNT(*)::text AS runs,
                    COALESCE(SUM(gpu_seconds), 0)::text AS gpu_seconds,
                    COALESCE(SUM(credits), 0)::text AS credits
               FROM video_jobs WHERE created_at >= ? GROUP BY status, runner, error_code`,
            [since],
          ),
          latest: await em.find(
            VideoJobRow,
            { createdAt: { $gte: since } },
            { orderBy: { createdAt: "desc" }, limit: RECENT_RUNS },
          ),
        }));
        monthGpuSeconds.total += Number(month[0]?.gpu_seconds ?? 0);
        for (const d of days14) perDay.set(d.day, (perDay.get(d.day) ?? 0) + Number(d.runs));
        const row = academyRow(tenantId, groups, VIDEO_GPU_MICROS_PER_HOUR);
        if (!row) continue;
        academies.push(row);
        tallyFailures(failures, groups);
        for (const j of latest)
          recent.push({
            jobId: j.id as string,
            tenantId,
            name: "",
            runner: j.runner,
            status: j.status,
            errorCode: j.status === "failed" ? (j.errorCode ?? null) : null,
            attempts: j.attempts ?? 0,
            gpuSeconds: j.gpuSeconds ?? 0,
            // The fake runner holds no GPU: no cost.
            estimatedCostMicros:
              j.runner === "fake"
                ? 0
                : estimatedCostMicros(j.gpuSeconds ?? 0, VIDEO_GPU_MICROS_PER_HOUR),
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
          spendMicros: estimatedCostMicros(monthGpuSeconds.total, VIDEO_GPU_MICROS_PER_HOUR),
          budgetMicros: VIDEO_GPU_MONTHLY_BUDGET_MICROS,
          perDay: perDaySeries(perDay, now),
        },
        academies,
        failures: failureList,
        recent: top,
        footage,
      };
    }),
);
