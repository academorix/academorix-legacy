/**
 * Athlete goals — what an athlete works towards with their coach: a skill (a player-card
 * attribute), a performance (a test metric), a commitment (attendance or weekly check-ins) or
 * a milestone.
 *
 * Owner decisions:
 *  - coaches set goals directly; athletes propose, and guardians propose for under-12s. The
 *    coach approves or declines (with a reason);
 *  - at most `goalLimit` active goals per athlete (3 by default, 1–10 per academy). Proposing
 *    beyond the limit is allowed; approving waits until a slot frees up;
 *  - suggestions (a later AI engine) only pre-fill a goal — `source: "suggested"` — and never
 *    overwrite a coach's decision;
 *  - under the card's `hideNumbersUnderAge` the athlete / family views show bars, labels and
 *    badges, never raw numbers: `hideGoalNumbers` strips them from the view model itself.
 */
import type { Iso, IsoDate } from "../core/ids";
import { cardShareDecision, type ShareDecision } from "../cards/player-card";
import type { SportKey } from "../sports/sports";
import { sport } from "../sports/sports";
import { PERFORMANCE_TESTS, type PerformanceTestKey } from "./performance-tests";

export type GoalType = "skill" | "performance" | "commitment" | "milestone";
export const GOAL_TYPES: readonly GoalType[] = ["skill", "performance", "commitment", "milestone"];

export type GoalStatus = "proposed" | "active" | "achieved" | "missed" | "dropped" | "declined";
export const GOAL_STATUSES: readonly GoalStatus[] = [
  "proposed",
  "active",
  "achieved",
  "missed",
  "dropped",
  "declined",
];
/** Statuses that are finished (the "Past goals" list). */
export const PAST_GOAL_STATUSES: readonly GoalStatus[] = [
  "achieved",
  "missed",
  "dropped",
  "declined",
];

/** Who the goal came from. `suggested` = pre-filled by a suggestion engine, accepted by a coach. */
export type GoalSource = "coach" | "athlete" | "guardian" | "suggested";
/** The role the creator acted in (`system` for automatic transitions). */
export type GoalRole = "coach" | "athlete" | "guardian" | "system";
export type GoalDirection = "higher" | "lower";
/** Commitment goals: an attendance rate over the goal window, or check-ins per week. */
export type CommitmentKind = "attendance" | "checkins";
/** The pace chip. `due_soon` = 7 days or fewer left; `overdue` = past the due date, still active. */
export type GoalPace = "on_track" | "behind" | "due_soon" | "overdue";
/** Who sees a goal: the athlete, their guardians and the coaches of the athlete's teams. */
export type GoalVisibility = "athlete_guardians_coaches";

export const GOAL_LIMIT_DEFAULT = 3;
export const GOAL_LIMIT_MIN = 1;
export const GOAL_LIMIT_MAX = 10;
/** Guardians may propose goals for athletes younger than this. */
export const GUARDIAN_PROPOSE_UNDER_AGE = 12;
/** A goal is `due_soon` with this many days (or fewer) left. */
export const GOAL_DUE_SOON_DAYS = 7;
/** Behind = more than this far below the expected linear pace. */
export const GOAL_PACE_TOLERANCE = 0.1;
export const GOAL_CHEER_MAX = 140;
export const GOAL_TITLE_MAX = 80;
/** The award template granted when a goal is achieved (reuses awards). */
export const GOAL_AWARD_TEMPLATE_NAME = "Goal achieved";

/**
 * A goal's target, flat so it travels as JSON unchanged. Meaning per type:
 *  - skill: `attribute` (player-card attribute key), `baseline` → `target` levels;
 *  - performance: `metricKey` (a performance test), `unit`, `direction`, `baseline` → `target`;
 *  - commitment: `commitment`; attendance → `target` = rate in % (baseline 0); check-ins →
 *    `target` = check-ins per week;
 *  - milestone: every field null (done / not done, confirmed by the coach).
 */
export interface GoalTarget {
  attribute: string | null;
  metricKey: string | null;
  unit: string | null;
  direction: GoalDirection;
  commitment: CommitmentKind | null;
  baseline: number | null;
  target: number | null;
}

export const EMPTY_TARGET: GoalTarget = {
  attribute: null,
  metricKey: null,
  unit: null,
  direction: "higher",
  commitment: null,
  baseline: null,
  target: null,
};

export interface GoalProgress {
  /** The latest value (card level, test result, attendance %, check-ins so far); null = none yet. */
  current: number | null;
  /** 0–1, direction-aware. */
  pct: number;
  /** Where linear progress would be today, 0–1. */
  expectedPct: number;
  onTrack: boolean;
  pace: GoalPace;
  /** The target is met (drives auto-achievement for performance / commitment / skill). */
  met: boolean;
  /** Whole days until the due date (negative when overdue). */
  daysLeft: number;
}

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

const DAY = 86_400_000;
const dayMs = (d: IsoDate) => Date.parse(`${d}T00:00:00Z`);
const isoDateOf = (d: Date): IsoDate => d.toISOString().slice(0, 10);
const addDays = (d: IsoDate, n: number): IsoDate => isoDateOf(new Date(dayMs(d) + n * DAY));

/** Whole weeks (at least 1) in a goal window. */
export function weeksIn(startedOn: IsoDate, dueDate: IsoDate): number {
  return Math.max(1, Math.round((dayMs(dueDate) - dayMs(startedOn)) / (7 * DAY)));
}

/** The number to reach for check-in commitments: per week × weeks in the window. */
export function checkInTotal(
  target: Pick<GoalTarget, "target">,
  startedOn: IsoDate,
  dueDate: IsoDate,
) {
  return Math.max(1, Math.round((target.target ?? 1) * weeksIn(startedOn, dueDate)));
}

/** pct = clamp((current − baseline) / (target − baseline)); direction is in the sign. */
export function progressPct(
  baseline: number | null,
  target: number | null,
  current: number | null,
  direction: GoalDirection,
): number {
  if (current === null || target === null) return 0;
  const base = baseline ?? 0;
  if (target === base) return targetMet(target, current, direction) ? 1 : 0;
  return clamp01((current - base) / (target - base));
}

export function targetMet(target: number, current: number, direction: GoalDirection): boolean {
  return direction === "lower" ? current <= target : current >= target;
}

export interface ProgressInput {
  type: GoalType;
  status: GoalStatus;
  target: GoalTarget;
  /** The window start: approval (or creation, for coach-set goals). */
  startedOn: IsoDate;
  dueDate: IsoDate;
  /** See `GoalProgress.current`. For check-ins: the count so far in the window. */
  current: number | null;
  /** Milestones: the coach confirmed it. */
  milestoneDone?: boolean;
  now: Date;
}

/** Expected linear progress for the elapsed part of the window, 0–1. */
export function expectedPace(startedOn: IsoDate, dueDate: IsoDate, now: Date): number {
  const span = dayMs(dueDate) - dayMs(startedOn);
  if (span <= 0) return 1;
  return clamp01((now.getTime() - dayMs(startedOn)) / span);
}

export function computeGoalProgress(i: ProgressInput): GoalProgress {
  const today = dayMs(isoDateOf(i.now));
  const daysLeft = Math.round((dayMs(i.dueDate) - today) / DAY);
  const expectedPct = expectedPace(i.startedOn, i.dueDate, i.now);
  let pct: number;
  let met: boolean;
  let current = i.current;
  if (i.type === "milestone") {
    met = !!i.milestoneDone || i.status === "achieved";
    pct = met ? 1 : 0;
    current = null;
  } else if (i.type === "commitment" && i.target.commitment === "checkins") {
    const total = checkInTotal(i.target, i.startedOn, i.dueDate);
    const n = current ?? 0;
    pct = clamp01(n / total);
    met = n >= total;
  } else {
    const t = i.target.target;
    const base =
      i.type === "commitment" ? 0 : (i.target.baseline ?? (current === null ? null : current));
    pct = progressPct(base, t, current, i.target.direction);
    met = current !== null && t !== null && targetMet(t, current, i.target.direction);
  }
  if (i.status === "achieved") {
    pct = 1;
    met = true;
  }
  // Milestones have no numeric pace: on track until due soon.
  const onTrack = i.type === "milestone" ? true : met || pct >= expectedPct - GOAL_PACE_TOLERANCE;
  let pace: GoalPace;
  if (i.status === "active" && daysLeft < 0 && !met) pace = "overdue";
  else if (i.status === "active" && daysLeft <= GOAL_DUE_SOON_DAYS && !met) pace = "due_soon";
  else pace = onTrack ? "on_track" : "behind";
  return { current, pct, expectedPct, onTrack, pace, met, daysLeft };
}

/**
 * A goal is achieved automatically when its target is met — performance and check-in
 * commitments as soon as it happens, attendance commitments only at the end of the window
 * (one session at 100% is not a season's commitment), skill goals when the coach's
 * assessment reaches the level. Milestones never: the coach confirms them.
 */
export function autoAchieves(
  type: GoalType,
  target: Pick<GoalTarget, "commitment">,
  progress: Pick<GoalProgress, "met" | "daysLeft">,
): boolean {
  if (!progress.met) return false;
  if (type === "milestone") return false;
  if (type === "commitment" && target.commitment === "attendance") return progress.daysLeft <= 0;
  return true;
}

// --- rules ----------------------------------------------------------------------------------------

export type GoalAction =
  | "approve"
  | "decline"
  | "achieve"
  | "confirm_milestone"
  | "miss"
  | "drop"
  | "extend";

/** Why `action` can't happen from `status`, or null. */
export function checkGoalTransition(
  goal: { status: GoalStatus; type: GoalType },
  action: GoalAction,
): string | null {
  const s = goal.status;
  switch (action) {
    case "approve":
    case "decline":
      return s === "proposed" ? null : "Only a proposed goal can be approved or declined";
    case "achieve":
    case "miss":
      return s === "active" ? null : "Only an active goal can finish";
    case "confirm_milestone":
      if (goal.type !== "milestone") return "Only milestones are confirmed by hand";
      return s === "active" ? null : "Only an active milestone can be confirmed";
    case "drop":
      return s === "active" || s === "proposed" ? null : "This goal has already finished";
    case "extend":
      return s === "active" || s === "missed"
        ? null
        : "Only an active or missed goal can be extended";
  }
}

export const nextStatus: Readonly<Record<GoalAction, GoalStatus>> = {
  approve: "active",
  decline: "declined",
  achieve: "achieved",
  confirm_milestone: "achieved",
  miss: "missed",
  drop: "dropped",
  extend: "active",
};

/** Approving needs a free slot: the limit counts active goals only (proposals don't). */
export function checkGoalLimit(activeCount: number, limit: number): string | null {
  return activeCount >= limit
    ? `This athlete already has ${activeCount} active goal${activeCount === 1 ? "" : "s"} (the limit is ${limit}). Finish or drop one first.`
    : null;
}

export function validateGoalLimit(v: unknown): string | null {
  return typeof v === "number" && Number.isInteger(v) && v >= GOAL_LIMIT_MIN && v <= GOAL_LIMIT_MAX
    ? null
    : `Choose a limit from ${GOAL_LIMIT_MIN} to ${GOAL_LIMIT_MAX}`;
}

/**
 * Who may start a goal for an athlete, and in which state it starts. Coaches (and academy
 * staff with `goals.manage`) create it `active`; the athlete and — for under-12s — a guardian
 * propose it. Returns null when the caller may not.
 */
export function goalEntry(
  who: { manage: boolean; self: boolean; guardian: boolean },
  athleteAge: number,
): { status: "active" | "proposed"; role: GoalRole; source: GoalSource } | null {
  if (who.manage) return { status: "active", role: "coach", source: "coach" };
  if (who.self) return { status: "proposed", role: "athlete", source: "athlete" };
  if (who.guardian && athleteAge < GUARDIAN_PROPOSE_UNDER_AGE)
    return { status: "proposed", role: "guardian", source: "guardian" };
  return null;
}

/**
 * The metrics a performance goal can target: the performance tests (results feed `current`)
 * and the wearable metrics (each imported wearable session records a reading).
 */
export interface GoalMetric {
  key: string;
  label: string;
  unit: string;
  direction: GoalDirection;
  decimals: number;
  /** Where readings come from: a recorded performance test, or a wearable session. */
  source: "test" | "wearable";
}

/** Wearable (Footbar) metrics a performance goal can target, per session. */
export const WEARABLE_GOAL_METRICS: readonly GoalMetric[] = [
  {
    key: "wearable.top_sprint_speed",
    label: "Top sprint speed (wearable)",
    unit: "km/h",
    direction: "higher",
    decimals: 1,
    source: "wearable",
  },
  {
    key: "wearable.acceleration",
    label: "Time to 18 km/h (wearable)",
    unit: "s",
    direction: "lower",
    decimals: 2,
    source: "wearable",
  },
  {
    key: "wearable.top_shot_speed",
    label: "Top shot speed (wearable)",
    unit: "km/h",
    direction: "higher",
    decimals: 1,
    source: "wearable",
  },
  {
    key: "wearable.shots",
    label: "Shots in a session (wearable)",
    unit: "",
    direction: "higher",
    decimals: 0,
    source: "wearable",
  },
];

export const GOAL_METRICS: readonly GoalMetric[] = [
  ...(Object.keys(PERFORMANCE_TESTS) as PerformanceTestKey[]).map((k): GoalMetric => {
    const t = PERFORMANCE_TESTS[k];
    return {
      key: t.key,
      label: t.label,
      unit: t.unit,
      direction: t.lowerIsBetter ? "lower" : "higher",
      decimals: t.decimals,
      source: "test",
    };
  }),
  ...WEARABLE_GOAL_METRICS,
];

/** The per-session numbers a wearable import carries (speeds in m/s, as the provider sends). */
export interface WearableSessionNumbers {
  maxSprintSpeedMps: number | null;
  accelerationS: number | null;
  maxShotSpeedMps: number | null;
  shotCount: number;
}

/**
 * One wearable session → its goal-metric readings, in each metric's unit. Missing / zero
 * measurements give no reading (a session without the ball records no shot speed).
 */
export function wearableGoalReadings(
  s: WearableSessionNumbers,
): { metricKey: string; value: number }[] {
  const kmh = (mps: number | null) =>
    mps !== null && Number.isFinite(mps) && mps > 0 ? Math.round(mps * 36) / 10 : null;
  const out: { metricKey: string; value: number }[] = [];
  const push = (metricKey: string, value: number | null) => {
    if (value !== null && Number.isFinite(value)) out.push({ metricKey, value });
  };
  push("wearable.top_sprint_speed", kmh(s.maxSprintSpeedMps));
  push(
    "wearable.acceleration",
    s.accelerationS !== null && s.accelerationS > 0
      ? Math.round(s.accelerationS * 100) / 100
      : null,
  );
  push("wearable.top_shot_speed", kmh(s.maxShotSpeedMps));
  push("wearable.shots", s.shotCount > 0 ? s.shotCount : null);
  return out;
}

export const goalMetric = (key: string | null | undefined) =>
  GOAL_METRICS.find((m) => m.key === key) ?? null;

/** Numeric card attributes a skill goal can target (ratings / numbers — not selects). */
export function skillAttributes(sportKey: SportKey | string) {
  return sport(sportKey).attributeSet.attributes.filter(
    (a) => a.type === "rating" || a.type === "number",
  );
}

export interface GoalDraft {
  type: GoalType;
  sport: SportKey | string;
  title: string;
  description?: string | null;
  target: GoalTarget;
  dueDate: IsoDate;
}

/** Field → message. Empty when the draft is valid. */
export function validateGoalDraft(d: GoalDraft, today: IsoDate): Record<string, string> {
  const e: Record<string, string> = {};
  const title = d.title.trim();
  if (!title) e.title = "Give the goal a title";
  else if (title.length > GOAL_TITLE_MAX)
    e.title = `Keep the title under ${GOAL_TITLE_MAX} characters`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.dueDate)) e.dueDate = "Choose a due date";
  else if (d.dueDate <= today) e.dueDate = "The due date must be in the future";
  else if (d.dueDate > addDays(today, 400)) e.dueDate = "Pick a due date within a year";
  const t = d.target;
  const num = (v: number | null) => typeof v === "number" && Number.isFinite(v);
  switch (d.type) {
    case "skill": {
      const def = skillAttributes(d.sport).find((a) => a.key === t.attribute);
      if (!def) e["target.attribute"] = "Choose a skill from the player card";
      else if (!num(t.target)) e["target.target"] = "Set the target level";
      else {
        if (def.max !== undefined && t.target! > def.max)
          e["target.target"] = `The highest level is ${def.max}`;
        if (num(t.baseline) && t.target! <= t.baseline!)
          e["target.target"] = "The target must be above the current level";
      }
      break;
    }
    case "performance": {
      const m = goalMetric(t.metricKey);
      if (!m) e["target.metricKey"] = "Choose a metric";
      else if (!num(t.target)) e["target.target"] = "Set the target";
      else if (num(t.baseline) && t.baseline === t.target)
        e["target.target"] = "The target must differ from the baseline";
      else if (num(t.baseline) && targetMet(t.target!, t.baseline!, m.direction))
        e["target.target"] =
          m.direction === "lower"
            ? "Lower is better here — the target must be below the baseline"
            : "The target must be above the baseline";
      break;
    }
    case "commitment":
      if (t.commitment === "attendance") {
        if (!num(t.target) || t.target! < 1 || t.target! > 100)
          e["target.target"] = "Set an attendance rate from 1 to 100%";
      } else if (t.commitment === "checkins") {
        if (!num(t.target) || !Number.isInteger(t.target) || t.target! < 1 || t.target! > 14)
          e["target.target"] = "Set 1 to 14 check-ins a week";
      } else e["target.commitment"] = "Choose attendance or weekly check-ins";
      break;
    case "milestone":
      break;
  }
  return e;
}

/** The target, normalised for its type (unit / direction filled from the metric). */
export function normalizeTarget(type: GoalType, t: GoalTarget): GoalTarget {
  switch (type) {
    case "skill":
      return { ...EMPTY_TARGET, attribute: t.attribute, baseline: t.baseline, target: t.target };
    case "performance": {
      const m = goalMetric(t.metricKey);
      return {
        ...EMPTY_TARGET,
        metricKey: t.metricKey,
        unit: m?.unit ?? t.unit,
        direction: m?.direction ?? t.direction,
        baseline: t.baseline,
        target: t.target,
      };
    }
    case "commitment":
      return {
        ...EMPTY_TARGET,
        commitment: t.commitment,
        unit: t.commitment === "attendance" ? "%" : "per week",
        baseline: t.commitment === "attendance" ? 0 : null,
        target: t.target,
      };
    case "milestone":
      return { ...EMPTY_TARGET };
  }
}

/**
 * The default due date: the end of the athlete's current term / season when it is more than a
 * week away, otherwise twelve weeks from today.
 */
export function defaultGoalDueDate(seasonEndsOn: IsoDate | null, today: IsoDate): IsoDate {
  if (seasonEndsOn && seasonEndsOn > addDays(today, GOAL_DUE_SOON_DAYS)) return seasonEndsOn;
  return addDays(today, 84);
}

/** Photos one check-in can carry (the drill done, the certificate earned, the board at the pool). */
export const GOAL_CHECK_IN_MAX_PHOTOS = 3;

export function validateCheckIn(
  input: { value: number | null; note: string | null; date: IsoDate; photoCount?: number },
  window: { startedOn: IsoDate; today: IsoDate },
): string | null {
  const note = input.note?.trim() ?? "";
  const photos = input.photoCount ?? 0;
  if (!Number.isInteger(photos) || photos < 0 || photos > GOAL_CHECK_IN_MAX_PHOTOS)
    return `Add up to ${GOAL_CHECK_IN_MAX_PHOTOS} photos`;
  if (input.value === null && !note && photos === 0) return "Add a value or a note";
  if (input.value !== null && (!Number.isFinite(input.value) || input.value < 0))
    return "The value must be a positive number";
  if (note.length > 500) return "Keep the note under 500 characters";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return "Choose a date";
  if (input.date > window.today) return "A check-in can't be in the future";
  if (input.date < window.startedOn) return "That date is before the goal started";
  return null;
}

/**
 * The minors consent rule, shared with the player card and certificates: a check-in photo of a
 * minor is kept and shown only while a guardian's photo consent stands. An adult's always is.
 */
export function checkInPhotoDecision(input: {
  age: number;
  guardianConsent: boolean;
}): ShareDecision {
  const d = cardShareDecision(input);
  if (d.allowed) return d;
  return {
    ...d,
    reason: "A guardian needs to give photo consent before a photo can be added to a check-in.",
  };
}

export function validateCheer(message: string): string | null {
  const m = message.trim();
  if (!m) return "Write a short message";
  if (m.length > GOAL_CHEER_MAX) return `Keep it under ${GOAL_CHEER_MAX} characters`;
  return null;
}

// --- junior privacy -------------------------------------------------------------------------------

/** The numeric fields of a goal view that `hideGoalNumbers` removes. */
export interface GoalNumbers {
  target: GoalTarget;
  progress: GoalProgress;
  numbersHidden: boolean;
}

/**
 * The goal with its raw numbers removed (baseline, target, current) — the bar's fraction,
 * pace, labels and badges stay. Used for athlete / family viewers under the card's
 * `hideNumbersUnderAge`, in the data layer, so no screen can show a number by mistake.
 */
export function hideGoalNumbers<G extends GoalNumbers>(goal: G): G {
  return {
    ...goal,
    numbersHidden: true,
    target: { ...goal.target, baseline: null, target: null },
    progress: { ...goal.progress, current: null },
  };
}

/** Timeline points: numbers dropped, the bar fraction kept. */
export function hideHistoryNumbers<P extends { value: number | null }>(points: readonly P[]): P[] {
  return points.map((p) => ({ ...p, value: null }));
}

/** Short label for a goal's target ("20m sprint 3.40 s → 3.20 s"); null when numbers are hidden. */
export function goalTargetSummary(
  type: GoalType,
  t: GoalTarget,
  sportKey: SportKey | string,
): string | null {
  if (t.target === null && type !== "milestone") return null;
  switch (type) {
    case "skill": {
      const label =
        skillAttributes(sportKey).find((a) => a.key === t.attribute)?.label ?? t.attribute;
      return t.baseline === null ? `${label} ${t.target}` : `${label} ${t.baseline} → ${t.target}`;
    }
    case "performance": {
      const m = goalMetric(t.metricKey);
      const u = m?.unit ?? t.unit ?? "";
      return t.baseline === null
        ? `${m?.label ?? t.metricKey} ${t.target} ${u}`.trim()
        : `${m?.label ?? t.metricKey} ${t.baseline} → ${t.target} ${u}`.trim();
    }
    case "commitment":
      return t.commitment === "attendance"
        ? `${t.target}% attendance`
        : `${t.target} check-ins a week`;
    case "milestone":
      return null;
  }
}

export interface GoalRecordLike {
  status: GoalStatus;
  dueDate: IsoDate;
  achievedAt: Iso | null;
}

/** Active goals whose due date has passed — the daily job marks them missed (unless met). */
export function isPastDue(g: GoalRecordLike, today: IsoDate): boolean {
  return g.status === "active" && g.dueDate < today;
}

/** Active goals entering the due-soon window today (the job notifies once). */
export function entersDueSoon(g: GoalRecordLike, today: IsoDate): boolean {
  return g.status === "active" && g.dueDate === addDays(today, GOAL_DUE_SOON_DAYS);
}
