/**
 * @file reminder-fail-safe.function.ts
 * @description The no-lead reminder run's fail-safe (ACA-3101 s6, CTO ruling 2 Dec), pure: a day
 * must never pass silently because iam, tenancy, the database or telling the owners failed.
 *
 *   - The `safety-no-lead-reminder` cron runs hourly. At {@link NO_LEAD_DAILY_HOUR_UTC}:00 UTC it is
 *     the daily run for every academy ({@link noLeadRunKind} "daily"); every other hour it reruns only
 *     the academies carrying a retry mark ("retries").
 *   - A failed run for one academy raises the Ops alert `safeguarding_reminder.check_failed` (academy
 *     id, attempt number, the uncovered count when it was known; counts only) at most once per
 *     academy per hour, and writes the academy's retry mark (attempt + 1) so the next hour tries
 *     again. The alert goes first: a mark written before a lost alert would swallow it.
 *   - A finished run clears the mark.
 *   - ACA-3115: when the run can't even list academies, one platform-level Ops alert
 *     (`safeguarding_reminder.run_failed`, no academy; run time + error class) at most once per
 *     hour, and a platform run mark makes the next hour's run the whole daily run
 *     ({@link runNoLeadHour}).
 *
 * Purpose: the decision logic of `remindNoLeadSafely` / `retryNoLeadChecks` (no-lead.action.ts),
 * with every effect injected so it is tested without Encore.
 * Boundary: no I/O of its own; the mark holds a count and two times, never a case, a child or a
 * person; the alert carries the academy id and counts only.
 * Runtime: any (pure TypeScript).
 * Governing contract: Linear ACA-3101 (s6); ACA-3115 (the listing failure); ACA-3088 s4 (the
 * per-case no-lead reminder).
 */

/** The UTC hour of the daily run for every academy (the cron's old daily schedule, 07:00 UTC). */
export const NO_LEAD_DAILY_HOUR_UTC = 7;

/** How long a retry mark lives without a new failure (hours): a day and two hours. */
export const NO_LEAD_RETRY_TTL_HOURS = 26;

/** Which academies an hourly run checks: all of them (the daily run), or only the marked ones. */
export type NoLeadRunKind = "daily" | "retries";

/** Where the run failed (a fixed word for the log; never sent to anyone). */
export type NoLeadCheckStage = "count" | "tell";

/** An academy's retry mark (the `noLeadRetries` keyspace): counts and times only. */
export interface NoLeadRetryMark {
  /** Failed runs in a row (1 after the first failure). */
  attempt: number;
  /** When the first failure of this streak happened (ISO). */
  since: string;
  /** The UTC hour (`YYYY-MM-DDTHH`) the Ops alert last went for this academy, or null. */
  alertedHour: string | null;
}

/** What the Ops alert carries: counts only (the academy id travels as the audit's tenant). */
export interface NoLeadCheckFailedAlert {
  /** The failed run's attempt number (1 = the first failure of the streak). */
  attempt: number;
  /** Open cases no lead covers, when the count was made before the failure; else null. */
  uncovered: number | null;
  /** The UTC hour the alert is for (`YYYY-MM-DDTHH`): its dedupe window. */
  hour: string;
}

/** What one academy's fail-safe run answers. */
export type NoLeadSafeResult =
  | { ok: true; cases: number; told: number }
  | {
      ok: false;
      stage: NoLeadCheckStage;
      attempt: number;
      uncovered: number | null;
      alerted: boolean;
    };

/**
 * A failure after the uncovered count was made (telling the owners failed): carries the count so
 * the Ops alert can say how many cases were left without a lead. Counts only.
 */
export class NoLeadCheckError extends Error {
  /** Where the run failed. */
  readonly stage: NoLeadCheckStage;
  /** Open cases no lead covers (known: the count was made). */
  readonly uncovered: number | null;

  /**
   * @param stage - where the run failed.
   * @param uncovered - the uncovered count when known.
   * @param message - a fixed, detail-free message.
   */
  constructor(stage: NoLeadCheckStage, uncovered: number | null, message: string) {
    super(message);
    this.name = "NoLeadCheckError";
    this.stage = stage;
    this.uncovered = uncovered;
  }
}

/**
 * The UTC hour of `now` as `YYYY-MM-DDTHH` (the alert's dedupe window).
 *
 * @param now - the moment.
 */
export function hourOf(now: Date): string {
  return now.toISOString().slice(0, 13);
}

/**
 * Which academies the hourly run at `now` checks: every academy at the daily hour, else only the
 * academies carrying a retry mark.
 *
 * @param now - the run's moment.
 */
export function noLeadRunKind(now: Date): NoLeadRunKind {
  return now.getUTCHours() === NO_LEAD_DAILY_HOUR_UTC ? "daily" : "retries";
}

/**
 * Whether a failed run at `now` raises the Ops alert: at most once per academy per hour.
 *
 * @param prev - the academy's retry mark, if any.
 * @param now - the failed run's moment.
 */
export function shouldAlertCheckFailed(prev: NoLeadRetryMark | undefined, now: Date): boolean {
  return prev?.alertedHour !== hourOf(now);
}

/**
 * The retry mark after a failed run at `now`.
 *
 * @param prev - the academy's retry mark, if any.
 * @param now - the failed run's moment.
 * @param alerted - whether the Ops alert went for this failure.
 */
export function nextRetryMark(
  prev: NoLeadRetryMark | undefined,
  now: Date,
  alerted: boolean,
): NoLeadRetryMark {
  return {
    attempt: (prev?.attempt ?? 0) + 1,
    since: prev?.since ?? now.toISOString(),
    alertedHour: alerted ? hourOf(now) : (prev?.alertedHour ?? null),
  };
}

/**
 * Where a run failed and the uncovered count when it was known: a {@link NoLeadCheckError} says so;
 * any other error (iam, tenancy or the database while counting) failed the count.
 *
 * @param e - what the run threw.
 */
export function failureOf(e: unknown): { stage: NoLeadCheckStage; uncovered: number | null } {
  return e instanceof NoLeadCheckError
    ? { stage: e.stage, uncovered: e.uncovered }
    : { stage: "count", uncovered: null };
}

/** The effects of one academy's fail-safe run (injected: Encore in production, fakes in tests). */
export interface NoLeadFailSafeDeps {
  /** The reminder itself (`remindNoLead`): throws when the count or telling the owners failed. */
  run(): Promise<{ cases: number; told: number }>;
  /** The academy's retry mark, if any. */
  readMark(): Promise<NoLeadRetryMark | undefined>;
  /** Write the academy's retry mark (26 h expiry). */
  writeMark(mark: NoLeadRetryMark): Promise<void>;
  /** Clear the academy's retry mark. */
  clearMark(): Promise<void>;
  /** Raise the Ops alert; answers whether it was recorded (never throws). */
  alertCheckFailed(alert: NoLeadCheckFailedAlert): Promise<boolean>;
  /** Log a failure (fixed words and counts only). */
  log(message: string, fields: Record<string, string | number | null>): void;
}

/**
 * One academy's reminder run that never fails silently: a finished run clears the retry mark; a
 * failed run alerts Ops (once per hour) and marks the academy for the next hour's retry. Never
 * throws.
 *
 * @param now - the run's moment.
 * @param deps - the run, the mark store, the alert and the log.
 */
export async function runNoLeadFailSafe(
  now: Date,
  deps: NoLeadFailSafeDeps,
): Promise<NoLeadSafeResult> {
  const prev = await deps.readMark().catch(() => undefined);
  try {
    const r = await deps.run();
    if (prev) await deps.clearMark().catch(() => undefined);
    return { ok: true, cases: r.cases, told: r.told };
  } catch (e) {
    const { stage, uncovered } = failureOf(e);
    const attempt = (prev?.attempt ?? 0) + 1;
    deps.log("safety: the no-lead reminder run failed; Ops alerted and a retry is marked", {
      stage,
      attempt,
      uncovered,
    });
    const alerted = shouldAlertCheckFailed(prev, now)
      ? await deps.alertCheckFailed({ attempt, uncovered, hour: hourOf(now) })
      : false;
    try {
      await deps.writeMark(nextRetryMark(prev, now, alerted));
    } catch {
      deps.log("safety: the no-lead retry mark was not written", { stage, attempt, uncovered });
    }
    return { ok: false, stage, attempt, uncovered, alerted };
  }
}

/*
 * ACA-3115: the run can't list academies. The hourly run starts by listing academies
 * (`knownTenants()`); when that throws (the safety database is down, for one), no academy is
 * reached, so no per-academy `check_failed` alert can fire. Instead ONE platform-level Ops alert,
 * `safeguarding_reminder.run_failed` (no academy; the run time and the error class only), goes at
 * most once per hour, and a platform run mark (the same shape as an academy's) makes the next
 * hourly run the whole daily run again, until one lists academies. A successful run sends nothing
 * and clears the mark. The run ends cleanly either way.
 */

/** What the platform-level Ops alert carries (ACA-3115): no academy, no message. */
export interface NoLeadRunFailedAlert {
  /** When the run happened (ISO). */
  at: string;
  /** The UTC hour (`YYYY-MM-DDTHH`): the alert's throttle window. */
  hour: string;
  /** The error's class name (`DriverException`, `APIError` …), never its message. */
  errorClass: string;
}

/** What one hourly run answers. */
export type NoLeadRunResult =
  | { listed: true; kind: NoLeadRunKind; academies: number; told: number }
  | { listed: false; attempt: number; alerted: boolean; errorClass: string };

/** The effects of one hourly run (injected: Encore in production, fakes in tests). */
export interface NoLeadRunDeps {
  /** Every academy (`knownTenants()`): throws when the safety database can't answer. */
  listTenants(): Promise<readonly string[]>;
  /** The platform run mark, if any (set while listing fails). */
  readRunMark(): Promise<NoLeadRetryMark | undefined>;
  /** Write the platform run mark (26 h expiry). */
  writeRunMark(mark: NoLeadRetryMark): Promise<void>;
  /** Clear the platform run mark. */
  clearRunMark(): Promise<void>;
  /** Whether an academy carries a retry mark (its own run failed). */
  isMarked(tenantId: string): Promise<boolean>;
  /** The fail-safe reminder for these academies (`remindNoLeadSafely` each; never throws). */
  remind(tenants: readonly string[]): Promise<{ academies: number; told: number }>;
  /** Raise the platform-level Ops alert; answers whether it was handed off (never throws). */
  alertRunFailed(alert: NoLeadRunFailedAlert): Promise<boolean>;
  /** Log (fixed words, counts and the error class only). */
  log(message: string, fields: Record<string, string | number | null>): void;
}

const CLASS_NAME = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

/**
 * The class name of what was thrown (never its message): the constructor's name, else the error's
 * `name`, else `Error`; `NonError` for a thrown non-Error.
 *
 * @param e - what was thrown.
 */
export function errorClassOf(e: unknown): string {
  if (!(e instanceof Error)) return "NonError";
  const ctor = (e as { constructor?: { name?: unknown } }).constructor?.name;
  for (const name of [ctor, e.name])
    if (typeof name === "string" && CLASS_NAME.test(name)) return name;
  return "Error";
}

/**
 * One hourly `safety-no-lead-reminder` run that never fails silently and never throws on a failed
 * listing (ACA-3115). The daily run (07:00 UTC, a forced run, or any hour while the platform run
 * mark stands) reminds every academy; other hours only the marked academies.
 *
 * @param now - the run's moment.
 * @param deps - the listing, the marks, the reminder, the alert and the log.
 * @param opts - `full`: remind every academy whatever the hour (the manual run).
 */
export async function runNoLeadHour(
  now: Date,
  deps: NoLeadRunDeps,
  opts: { full?: boolean } = {},
): Promise<NoLeadRunResult> {
  const prev = await deps.readRunMark().catch(() => undefined);
  let tenants: readonly string[];
  try {
    tenants = await deps.listTenants();
  } catch (e) {
    const errorClass = errorClassOf(e);
    const attempt = (prev?.attempt ?? 0) + 1;
    deps.log("safety: the no-lead reminder run could not list academies; Ops alerted, retrying", {
      errorClass,
      attempt,
    });
    const alerted = shouldAlertCheckFailed(prev, now)
      ? await deps.alertRunFailed({ at: now.toISOString(), hour: hourOf(now), errorClass })
      : false;
    try {
      await deps.writeRunMark(nextRetryMark(prev, now, alerted));
    } catch {
      deps.log("safety: the no-lead run mark was not written", { errorClass, attempt });
    }
    return { listed: false, attempt, alerted, errorClass };
  }
  const kind: NoLeadRunKind = opts.full || prev ? "daily" : noLeadRunKind(now);
  const picked: string[] = [];
  if (kind === "daily") picked.push(...tenants);
  else for (const t of tenants) if (await deps.isMarked(t).catch(() => false)) picked.push(t);
  const r = await deps.remind(picked);
  if (prev && kind === "daily") await deps.clearRunMark().catch(() => undefined);
  return { listed: true, kind, academies: r.academies, told: r.told };
}
