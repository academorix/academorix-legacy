/**
 * The pure part of `GET /health/deep` (no Encore imports, so it unit-tests without the daemon):
 * turns the probes into the public answer and holds the 15 s in-memory cache.
 *
 * Components (row 0.15, register D-208): the config database, the cron-driven jobs, and three
 * services a family or an academy notices first when they fail: sign-in (identity), payments
 * (commerce) and notifications. Each is a read-only probe of that service and its database,
 * never a provider call (no Stripe, email or SMS request), each with its own timeout, so one slow
 * service cannot hold the answer.
 */

export type DatabaseCheck = "ok" | "fail";
export type JobsCheck = "ok" | "stale" | "unknown";
export type ComponentCheck = "ok" | "fail";

export interface DeepHealth {
  ok: boolean;
  checks: {
    database: DatabaseCheck;
    jobs: JobsCheck;
    signIn: ComponentCheck;
    payments: ComponentCheck;
    notifications: ComponentCheck;
  };
  checkedAt: string;
}

/** The cron-driven work counts as running when its heartbeat is at most this old. */
export const JOBS_FRESH_MS = 15 * 60_000;
/** A monitor cannot make the check run the probes more often than this. */
export const DEEP_CACHE_MS = 15_000;
/** One probe that has not answered in this long counts as failed. */
export const PROBE_TIMEOUT_MS = 3_000;

/** `lastRunAt` null = nothing has ever run (fresh environment): unknown, never a failure. */
export function jobsState(lastRunAt: string | null, now: number): JobsCheck {
  if (lastRunAt === null) return "unknown";
  const at = Date.parse(lastRunAt);
  if (Number.isNaN(at)) return "unknown";
  return now - at <= JOBS_FRESH_MS ? "ok" : "stale";
}

export interface DeepProbes {
  database: () => Promise<void>;
  /**
   * ISO time of the last background run, or null when none was ever recorded. It is the
   * notifications service's own heartbeat, so its answer also proves that service is up.
   */
  lastJobRun: () => Promise<string | null>;
  /** Identity answers and reads its database (sign-in). */
  signIn: () => Promise<void>;
  /** Commerce answers and reads its database (payments). */
  payments: () => Promise<void>;
}

/** The probe's result, or a rejection once `ms` have passed. */
export function withTimeout<T>(p: Promise<T>, ms = PROBE_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("probe timed out")), ms);
  });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

const component = (probe: () => Promise<void>, ms: number): Promise<ComponentCheck> =>
  withTimeout(Promise.resolve().then(probe), ms).then(
    () => "ok" as const,
    () => "fail" as const,
  );

export async function runDeepCheck(
  probes: DeepProbes,
  now: number,
  timeoutMs = PROBE_TIMEOUT_MS,
): Promise<DeepHealth> {
  // The jobs heartbeat is read once and gives two answers: the jobs' freshness and whether the
  // notifications service answered at all.
  const heartbeat = withTimeout(Promise.resolve().then(probes.lastJobRun), timeoutMs).then(
    (last) => ({ answered: true as const, last }),
    () => ({ answered: false as const, last: null }),
  );
  const [database, signIn, payments, beat] = await Promise.all([
    component(probes.database, timeoutMs),
    component(probes.signIn, timeoutMs),
    component(probes.payments, timeoutMs),
    heartbeat,
  ]);
  // An unreachable jobs service is a failure to run them, not an unknown.
  const jobs: JobsCheck = beat.answered ? jobsState(beat.last, now) : "stale";
  const notifications: ComponentCheck = beat.answered ? "ok" : "fail";
  return {
    ok:
      database === "ok" &&
      jobs !== "stale" &&
      signIn === "ok" &&
      payments === "ok" &&
      notifications === "ok",
    checks: { database, jobs, signIn, payments, notifications },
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
