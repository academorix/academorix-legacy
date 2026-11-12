/**
 * The pure part of `GET /health/deep` (no Encore imports, so it unit-tests without the daemon):
 * turns the two probes into the public answer and holds the 15 s in-memory cache.
 */

export type DatabaseCheck = "ok" | "fail";
export type JobsCheck = "ok" | "stale" | "unknown";

export interface DeepHealth {
  ok: boolean;
  checks: { database: DatabaseCheck; jobs: JobsCheck };
  checkedAt: string;
}

/** The cron-driven work counts as running when its heartbeat is at most this old. */
export const JOBS_FRESH_MS = 15 * 60_000;
/** A monitor cannot make the check run the probes more often than this. */
export const DEEP_CACHE_MS = 15_000;

/** `lastRunAt` null = nothing has ever run (fresh environment): unknown, never a failure. */
export function jobsState(lastRunAt: string | null, now: number): JobsCheck {
  if (lastRunAt === null) return "unknown";
  const at = Date.parse(lastRunAt);
  if (Number.isNaN(at)) return "unknown";
  return now - at <= JOBS_FRESH_MS ? "ok" : "stale";
}

export interface DeepProbes {
  database: () => Promise<void>;
  /** ISO time of the last background run, or null when none was ever recorded. */
  lastJobRun: () => Promise<string | null>;
}

export async function runDeepCheck(probes: DeepProbes, now: number): Promise<DeepHealth> {
  const database: DatabaseCheck = await probes.database().then(
    () => "ok" as const,
    () => "fail" as const,
  );
  // An unreachable jobs service is a failure to run them, not an unknown.
  const jobs: JobsCheck = await probes.lastJobRun().then(
    (last) => jobsState(last, now),
    () => "stale" as const,
  );
  return {
    ok: database === "ok" && jobs !== "stale",
    checks: { database, jobs },
    checkedAt: new Date(now).toISOString(),
  };
}

/** One in-memory answer per instance, reused for `DEEP_CACHE_MS`; concurrent callers share a run. */
export function cachedDeepCheck(probes: DeepProbes, clock: () => number = Date.now) {
  let held: { at: number; value: Promise<DeepHealth> } | null = null;
  return (): Promise<DeepHealth> => {
    const now = clock();
    if (held && now - held.at < DEEP_CACHE_MS) return held.value;
    const value = runDeepCheck(probes, now);
    held = { at: now, value };
    return value;
  };
}
