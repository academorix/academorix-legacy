/**
 * Gradings (row 2.34) — a grading session tests a group of students for the next grade of a
 * graded sport (belts in karate; any sport whose card config names a `grade` attribute with an
 * ordered option list). A pass moves the card to the next grade with zero stripes; a fail or an
 * absence leaves the card as it is. The grade arithmetic is `belts.ts`; this file adds the
 * session's own rules and the award auto-grant rules (attendance streak, goal achieved, grade
 * passed). Pure: no I/O, no clock.
 */
import { beltProgress, passGrading, type BeltProgress } from "../sports/belts";
import { CARD_CONFIGS } from "../cards/card-config";
import type { Id, Iso } from "../core/ids";
import { SPORTS, type SportKey } from "../sports/sports";

// --- the grade ladder of a sport -------------------------------------------------------------------

export interface GradeLadder {
  /** The card attribute that holds the grade ("belt"). */
  attribute: string;
  /** The card attribute that holds the stripes; "" when the sport has none. */
  stripesAttribute: string;
  maxStripes: number;
  /** Lowest first. */
  order: readonly string[];
}

/** The grade ladder of a sport, or null when the sport isn't graded (no ordered grade list). */
export function gradeLadder(sportKey: string): GradeLadder | null {
  if (!Object.hasOwn(SPORTS, sportKey)) return null;
  const grade = CARD_CONFIGS[sportKey as SportKey]?.grade;
  if (!grade) return null;
  const def = SPORTS[sportKey as SportKey].attributeSet.attributes.find(
    (d) => d.key === grade.attribute,
  );
  const order = (def as { options?: readonly string[] } | undefined)?.options ?? [];
  if (order.length < 2) return null;
  return {
    attribute: grade.attribute,
    stripesAttribute: grade.stripesAttribute,
    maxStripes: grade.maxStripes,
    order,
  };
}

type CardValues = Readonly<Record<string, number | string | boolean | undefined>>;

/** Where a student stands on the ladder, read from their card values. */
export function gradeProgress(ladder: GradeLadder, values: CardValues): BeltProgress {
  return beltProgress(
    ladder.order,
    values[ladder.attribute],
    ladder.stripesAttribute ? values[ladder.stripesAttribute] : 0,
    ladder.maxStripes,
  );
}

// --- sessions and candidates -------------------------------------------------------------------

/** The award template a passed grading issues (one per graded sport, made on first use). */
export const GRADING_AWARD_TEMPLATE_NAME = "Grading passed";

export type GradingSessionStatus = "planned" | "completed" | "cancelled";
export const GRADING_SESSION_STATUS_LABEL: Readonly<Record<GradingSessionStatus, string>> = {
  planned: "Planned",
  completed: "Completed",
  cancelled: "Cancelled",
};

export type GradingOutcome = "pending" | "passed" | "failed" | "absent";
export const GRADING_OUTCOMES: readonly GradingOutcome[] = [
  "pending",
  "passed",
  "failed",
  "absent",
];
export const GRADING_OUTCOME_LABEL: Readonly<Record<GradingOutcome, string>> = {
  pending: "To grade",
  passed: "Passed",
  failed: "Not yet",
  absent: "Absent",
};

export interface GradingSession {
  id: Id<"gradingSession">;
  teamId: Id<"team">;
  sportKey: SportKey;
  title: string;
  /** YYYY-MM-DD. */
  heldOn: string;
  examinerName: string;
  status: GradingSessionStatus;
  createdAt: Iso;
  completedAt: Iso | null;
  version: number;
}

export interface GradingCandidate {
  id: Id<"gradingCandidate">;
  sessionId: Id<"gradingSession">;
  enrollmentId: Id<"enrollment">;
  athleteId: Id<"athlete">;
  fromGrade: string;
  fromStripes: number;
  outcome: GradingOutcome;
  /** The grade reached on a pass. */
  toGrade: string | null;
  note: string | null;
  decidedAt: Iso | null;
}

export interface GradingSessionDraft {
  title: string;
  heldOn: string;
  examinerName: string;
}

export function validateGradingSession(d: GradingSessionDraft): Record<string, string> {
  const errors: Record<string, string> = {};
  const title = d.title.trim();
  if (title.length < 2 || title.length > 80) errors.title = "Name the grading (2 to 80 characters)";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.heldOn) || Number.isNaN(Date.parse(`${d.heldOn}T00:00:00Z`)))
    errors.heldOn = "Pick the grading date";
  if (d.examinerName.trim().length > 80) errors.examinerName = "The examiner's name is too long";
  return errors;
}

/** Why this student can't be entered for a grading, or null. */
export function gradingEntryBlocker(ladder: GradeLadder, values: CardValues): string | null {
  const p = gradeProgress(ladder, values);
  if (p.index < 0) return "Set the student's current grade on their card first";
  if (p.isTop) return `${p.belt} is the top grade`;
  if (!p.readyToGrade) {
    const left = p.maxStripes - p.stripes;
    return `Needs ${left} more stripe${left === 1 ? "" : "s"} before grading`;
  }
  return null;
}

/**
 * The card values a result writes. A pass is the next grade with zero stripes; anything else
 * writes nothing. A string is why a pass can't be recorded.
 */
export function gradingResultValues(
  ladder: GradeLadder,
  values: CardValues,
  outcome: Exclude<GradingOutcome, "pending">,
): { toGrade: string; values: Record<string, string | number> } | null | string {
  if (outcome !== "passed") return null;
  const p = gradeProgress(ladder, values);
  const next = passGrading(ladder.order, p.belt ?? "", p.stripes, ladder.maxStripes);
  if (typeof next === "string") return next;
  const out: Record<string, string | number> = { [ladder.attribute]: next.belt };
  if (ladder.stripesAttribute) out[ladder.stripesAttribute] = 0;
  return { toGrade: next.belt, values: out };
}

/** Why a session can't be completed, or null: every candidate needs a result. */
export function gradingCompletionBlocker(
  candidates: readonly Pick<GradingCandidate, "outcome">[],
): string | null {
  if (candidates.length === 0) return "Add at least one student before completing the grading";
  const pending = candidates.filter((c) => c.outcome === "pending").length;
  if (pending > 0)
    return `${pending} student${pending === 1 ? " still needs" : "s still need"} a result`;
  return null;
}

export interface GradingTally {
  candidates: number;
  passed: number;
  failed: number;
  absent: number;
  pending: number;
}

export function gradingTally(
  candidates: readonly Pick<GradingCandidate, "outcome">[],
): GradingTally {
  const n = (o: GradingOutcome) => candidates.filter((c) => c.outcome === o).length;
  return {
    candidates: candidates.length,
    passed: n("passed"),
    failed: n("failed"),
    absent: n("absent"),
    pending: n("pending"),
  };
}

// --- award auto-grant rules ----------------------------------------------------------------------

export type AwardAutoTrigger = "attendance_streak" | "goal_achieved" | "grade_passed";
export const AWARD_AUTO_TRIGGERS: readonly AwardAutoTrigger[] = [
  "attendance_streak",
  "goal_achieved",
  "grade_passed",
];
export const AWARD_AUTO_TRIGGER_LABEL: Readonly<Record<AwardAutoTrigger, string>> = {
  attendance_streak: "Attendance streak",
  goal_achieved: "Goal achieved",
  grade_passed: "Grading passed",
};

/**
 * When an award template issues by itself:
 * - `attendance_streak`: every `sessions` attended sessions in a row (10, 20, 30…);
 * - `goal_achieved`: each goal the athlete achieves;
 * - `grade_passed`: a passed grading — any grade, or only `grade` when it is set.
 */
export type AwardAutoRule =
  | { trigger: "attendance_streak"; sessions: number }
  | { trigger: "goal_achieved" }
  | { trigger: "grade_passed"; grade: string | null };

export const ATTENDANCE_STREAK_MIN = 2;
export const ATTENDANCE_STREAK_MAX = 200;

/** The rule as stored (unknown fields dropped), or why it isn't valid. */
export function parseAwardAutoRule(input: unknown): AwardAutoRule | null | string {
  if (input === null || input === undefined) return null;
  if (typeof input !== "object") return "The automatic rule isn't valid";
  const r = input as { trigger?: unknown; sessions?: unknown; grade?: unknown };
  switch (r.trigger) {
    case "attendance_streak": {
      const n = Number(r.sessions);
      if (!Number.isInteger(n) || n < ATTENDANCE_STREAK_MIN || n > ATTENDANCE_STREAK_MAX)
        return `A streak is ${ATTENDANCE_STREAK_MIN} to ${ATTENDANCE_STREAK_MAX} sessions in a row`;
      return { trigger: "attendance_streak", sessions: n };
    }
    case "goal_achieved":
      return { trigger: "goal_achieved" };
    case "grade_passed": {
      const grade = typeof r.grade === "string" && r.grade.trim() ? r.grade.trim() : null;
      return { trigger: "grade_passed", grade };
    }
    default:
      return "Pick when the award is granted: attendance streak, goal achieved or grading passed";
  }
}

/** The rule in words ("Every 10 sessions in a row"). */
export function awardAutoRuleLabel(rule: AwardAutoRule | null): string {
  if (!rule) return "Issued by hand";
  switch (rule.trigger) {
    case "attendance_streak":
      return `Every ${rule.sessions} sessions in a row`;
    case "goal_achieved":
      return "When a goal is achieved";
    case "grade_passed":
      return rule.grade ? `When ${rule.grade} is passed` : "When a grading is passed";
  }
}

export interface StreakMark {
  /** The register's event id: the key of the streak that ends on it. */
  eventId: string;
  attended: boolean;
  /** Epoch ms of the session. */
  at: number;
}

/**
 * The event ids on which a streak of `sessions` attended sessions completes: the 10th, 20th,
 * 30th… attended session in an unbroken run. An absence resets the run. Each id is a stable
 * key, so a redelivered register grants nothing twice.
 */
export function streakMilestones(marks: readonly StreakMark[], sessions: number): string[] {
  if (!Number.isInteger(sessions) || sessions < 1) return [];
  const ordered = [...marks].sort((x, y) => x.at - y.at || x.eventId.localeCompare(y.eventId));
  const out: string[] = [];
  let run = 0;
  for (const m of ordered) {
    if (!m.attended) {
      run = 0;
      continue;
    }
    run += 1;
    if (run % sessions === 0) out.push(m.eventId);
  }
  return out;
}

/** The athlete's current run of attended sessions (0 after an absence). */
export function currentStreak(marks: readonly StreakMark[]): number {
  const ordered = [...marks].sort((x, y) => y.at - x.at || y.eventId.localeCompare(x.eventId));
  let run = 0;
  for (const m of ordered) {
    if (!m.attended) break;
    run += 1;
  }
  return run;
}

/** Whether a `grade_passed` rule fires for the grade just reached. */
export function gradeRuleMatches(
  rule: Extract<AwardAutoRule, { trigger: "grade_passed" }>,
  toGrade: string,
): boolean {
  return rule.grade === null || rule.grade.toLowerCase() === toGrade.toLowerCase();
}
