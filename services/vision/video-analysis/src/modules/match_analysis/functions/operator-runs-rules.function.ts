// Academorix file contract:
// Purpose: the arithmetic of the operator's runs view: one academy's grouped job counts become its row (runs, compute seconds, footage minutes, estimates at the rates an operator set), totals per kind of work, and failures tallied by stable code.
// Boundary: pure functions over the grouped rows the SQL returns; no database, no Encore; counts, seconds, minutes and integer money only.
// Runtime: encore service (video-analysis), also plain node for tests
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import {
  FOOTAGE_METERED_KINDS,
  isVideoJobKind,
} from "../../kind/functions/kind-jobs-rules.function";
import {
  footageAmountMinor,
  type FootageMinutePrice,
} from "../../video_analysis/functions/metering-rules.function";
import type { VideoRunsAcademyWire, VideoRunsKindWire } from "./operator-runs-wire.function";
import { isWaitingRunner } from "../../cloudrun/functions/worker-target.function";

/**
 * A runner that holds no machine and no allowance: the fake, and a request waiting for a video worker
 * target (ACA-3996, `WAITING_RUNNER`), which ran nowhere. Never a cost, never a video held or used.
 */
const holdsNothing = (runner: string) => runner === "fake" || isWaitingRunner(runner);

/**
 * One `GROUP BY status, runner, error_code, kind` row of `video_jobs` (numbers arrive as text). A
 * row without a kind is a match (every job before migration 11).
 */
export interface RunGroup {
  status: string;
  runner: string;
  error_code: string | null;
  runs: string;
  gpu_seconds: string;
  credits: string;
  kind?: string;
  footage_minutes?: string;
}

/**
 * What an hour of a runner costs us in micro-US$, or null while it has no price. The fake costs
 * nothing; the AWS GPU runner and the developer machine are counted at the GPU's list price (as
 * before); the CPU Cloud Run job in me-central1 ("cloudrun", ADR 0073) is counted at the rate an
 * operator set from Google's me-central1 list price (`video.metering.cloudRunMicrosPerHour`, no
 * default: ADR 0073 rule 12), and as not priced while none is set, never at the GPU's price.
 */
export function runnerMicrosPerHour(
  runner: string,
  gpuMicrosPerHour: number,
  cloudRunMicrosPerHour: number | null = null,
): number | null {
  if (holdsNothing(runner)) return 0;
  if (runner === "cloudrun") return cloudRunMicrosPerHour;
  // The EU GPU job (ADR 0073 addendum) has no rate yet: not priced, never at another runner's price.
  if (runner === "cloudrun-gpu") return null;
  return gpuMicrosPerHour;
}

/** One run's estimate in micro-US$, or null when its runner has no price yet. */
export function runCostMicros(
  runner: string,
  seconds: number,
  gpuMicrosPerHour: number,
  cloudRunMicrosPerHour: number | null = null,
): number | null {
  const price = runnerMicrosPerHour(runner, gpuMicrosPerHour, cloudRunMicrosPerHour);
  return price === null ? null : estimatedCostMicros(seconds, price);
}

/**
 * The AWS GPU runners priced at the GPU list price (the fake holds no machine; the CPU job has its
 * own rate; the Cloud Run GPU job is not priced until it has one).
 */
const gpuCosts = (runner: string) =>
  !holdsNothing(runner) && runner !== "cloudrun" && runner !== "cloudrun-gpu";

/**
 * Seconds as money at each runner's rate: the GPU runners' seconds at the GPU price, the CPU
 * job's at its rate while one is set (left out while none is), the fake's never.
 */
function costOfSeconds(
  rows: readonly { runner: string; seconds: number }[],
  gpuMicrosPerHour: number,
  cloudRunMicrosPerHour: number | null,
): number {
  const add = (pick: (runner: string) => boolean) =>
    rows.filter((r) => pick(r.runner)).reduce((n, r) => n + r.seconds, 0);
  const cpu =
    cloudRunMicrosPerHour === null
      ? 0
      : estimatedCostMicros(
          add((r) => r === "cloudrun"),
          cloudRunMicrosPerHour,
        );
  return estimatedCostMicros(add(gpuCosts), gpuMicrosPerHour) + cpu;
}

/** The month card's spend: the seconds of each priced runner at its rate (unpriced ones left out). */
export function pricedSpendMicros(
  rows: readonly { runner: string; gpu_seconds: string }[],
  gpuMicrosPerHour: number,
  cloudRunMicrosPerHour: number | null = null,
): number {
  return costOfSeconds(
    rows.map((r) => ({ runner: r.runner, seconds: Number(r.gpu_seconds) })),
    gpuMicrosPerHour,
    cloudRunMicrosPerHour,
  );
}

/** A group's kind of work (a row from before migration 11 is a match). */
const kindOf = (g: Pick<RunGroup, "kind">) => g.kind ?? "match";
/** The kinds paid in Video Analytics videos (the ones metered in footage minutes). */
const paidInVideos = (g: RunGroup) =>
  (FOOTAGE_METERED_KINDS as readonly string[]).includes(kindOf(g));

const isOpen = (g: RunGroup) => g.status === "queued" || g.status === "running";
const sum = (
  groups: readonly RunGroup[],
  pick: (g: RunGroup) => boolean,
  field: "runs" | "gpu_seconds" | "credits" | "footage_minutes" = "runs",
) => groups.filter(pick).reduce((n, g) => n + Number(g[field] ?? 0), 0);

/** The rates an operator set (both null while unset: nothing is estimated with a guess). */
export interface MeteringRates {
  cloudRunMicrosPerHour?: number | null;
  footagePrice?: FootageMinutePrice | null;
}

/** An academy's row, or null when it had no run in the window. The name is filled in later. */
export function academyRow(
  tenantId: string,
  groups: readonly RunGroup[],
  microsPerHour = 0,
  rates: MeteringRates = {},
): VideoRunsAcademyWire | null {
  const runs = sum(groups, () => true);
  if (!runs) return null;
  const cloudRate = rates.cloudRunMicrosPerHour ?? null;
  const footageMinutes = sum(groups, () => true, "footage_minutes");
  return {
    tenantId,
    name: "",
    runs,
    succeeded: sum(groups, (g) => g.status === "succeeded"),
    failed: sum(groups, (g) => g.status === "failed"),
    open: sum(groups, isOpen),
    gpuSeconds: sum(groups, () => true, "gpu_seconds"),
    credits: sum(groups, () => true, "credits"),
    // The fake runner is never metered (allowance.ts `allowanceFor`); a highlight cut, a skills
    // clip or a trial day's clips reserve no video (kind-jobs-rules.ts).
    videosUsed: sum(
      groups,
      (g) => !holdsNothing(g.runner) && paidInVideos(g) && g.status === "succeeded",
    ),
    videosHeld: sum(groups, (g) => !holdsNothing(g.runner) && paidInVideos(g) && isOpen(g)),
    // The fake runner holds no machine: its seconds are not costs. A runner without a rate (the CPU
    // job until an operator sets one) is left out of the estimate and counted in `unpricedRuns`.
    estimatedCostMicros: costOfSeconds(
      groups.map((g) => ({ runner: g.runner, seconds: Number(g.gpu_seconds) })),
      microsPerHour,
      cloudRate,
    ),
    unpricedRuns: sum(
      groups,
      (g) => runnerMicrosPerHour(g.runner, microsPerHour, cloudRate) === null,
    ),
    footageMinutes,
    // The owner's price per footage minute (no default): null while none is set.
    footageAmountMinor: footageAmountMinor(footageMinutes, rates.footagePrice ?? null),
  };
}

/**
 * Add one academy's groups to the totals per kind of work: runs, footage minutes and compute
 * seconds (GPU, or CPU for the Doha job). Unknown kinds are left out.
 */
export function addKindTotals(
  into: Map<string, VideoRunsKindWire>,
  groups: readonly RunGroup[],
): void {
  for (const g of groups) {
    const kind = kindOf(g);
    if (!isVideoJobKind(kind)) continue;
    const t = into.get(kind) ?? { kind, runs: 0, footageMinutes: 0, computeSeconds: 0 };
    t.runs += Number(g.runs);
    t.footageMinutes += Number(g.footage_minutes ?? 0);
    t.computeSeconds += Number(g.gpu_seconds);
    into.set(kind, t);
  }
}

/** Add one academy's failed runs to the running tally by error code ("unknown" when none was recorded). */
export function tallyFailures(into: Map<string, number>, groups: readonly RunGroup[]): void {
  for (const g of groups)
    if (g.status === "failed") {
      const code = g.error_code ?? "unknown";
      into.set(code, (into.get(code) ?? 0) + Number(g.runs));
    }
}

/** GPU seconds as an estimated cost in micro-US$ (whole micro-dollars). */
export const estimatedCostMicros = (gpuSeconds: number, microsPerHour: number): number =>
  Math.round((Math.max(0, gpuSeconds) / 3600) * microsPerHour);

/** The UTC month `YYYY-MM` of a time. */
export const monthOf = (d: Date): string => d.toISOString().slice(0, 7);

/** The first instant of that UTC month. */
export const monthStart = (d: Date): Date =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));

/** The last `n` UTC days up to and including `now`, oldest first, each with its runs (0 when none). */
export function perDaySeries(
  counts: ReadonlyMap<string, number>,
  now: Date,
  n = 14,
): { day: string; runs: number }[] {
  const out: { day: string; runs: number }[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const day = new Date(now.getTime() - i * 86_400_000).toISOString().slice(0, 10);
    out.push({ day, runs: counts.get(day) ?? 0 });
  }
  return out;
}
