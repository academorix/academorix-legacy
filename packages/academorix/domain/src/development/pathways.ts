/**
 * Pathways (grassroots → development → elite squad), promotion criteria, and scouting.
 *
 * Scouting notes are restricted records: a note is never shown to athletes or guardians,
 * and its visibility (`private` / `coaches` / `panel`) is decided here, in one function
 * the API calls on every read.
 */
import type { Id, Iso, IsoDate } from "../core/ids";
import type { SportKey } from "../sports/sports";

export interface PromotionCriteria {
  /** Minimum age on the review date. */
  minAge?: number;
  /** Minimum attendance over the last 90 days, %. */
  minAttendancePct?: number;
  /** Minimum months in the current stage. */
  minMonthsInStage?: number;
  /** Minimum norm percentile per test (latest result). */
  tests?: readonly { testKey: string; minPercentile: number }[];
  /** Minimum player-card overall (rating sports). */
  minOverall?: number;
  /** A coach has recommended the athlete. */
  coachRecommendation?: boolean;
}

export interface PathwayStage {
  key: string;
  label: string;
  /** Teams that make up this stage. A team belongs to at most one stage of a pathway. */
  teamIds: readonly Id<"team">[];
  /** What it takes to move *up into the next* stage. Ignored on the last stage. */
  criteria: PromotionCriteria;
}

export interface Pathway {
  id: Id<"pathway">;
  name: string;
  sportKey: SportKey;
  /** Ordered from entry level to the top stage. */
  stages: readonly PathwayStage[];
  updatedAt: Iso;
}

/** Why a pathway definition is invalid (one message per problem). */
export function validatePathway(p: Pick<Pathway, "name" | "stages">): string[] {
  const errors: string[] = [];
  if (!p.name.trim()) errors.push("Give the pathway a name");
  if (p.stages.length < 2) errors.push("A pathway needs at least two stages");
  const keys = new Set<string>();
  const teams = new Map<string, string>();
  for (const s of p.stages) {
    if (!s.label.trim()) errors.push("Every stage needs a name");
    if (keys.has(s.key)) errors.push(`Stage "${s.label}" appears twice`);
    keys.add(s.key);
    for (const t of s.teamIds) {
      const other = teams.get(t);
      if (other)
        errors.push(`A team can only sit in one stage (it is in "${other}" and "${s.label}")`);
      teams.set(t, s.label);
    }
    const c = s.criteria;
    if (c.minAttendancePct !== undefined && (c.minAttendancePct < 0 || c.minAttendancePct > 100))
      errors.push(`${s.label}: attendance must be 0–100%`);
    for (const tc of c.tests ?? [])
      if (tc.minPercentile < 1 || tc.minPercentile > 99)
        errors.push(`${s.label}: test percentiles must be 1–99`);
  }
  return errors;
}

/** The stage a team sits in, with its index, or null. */
export function stageOfTeam(
  p: Pathway,
  teamId: string,
): { stage: PathwayStage; index: number } | null {
  const index = p.stages.findIndex((s) => s.teamIds.includes(teamId as Id<"team">));
  return index < 0 ? null : { stage: p.stages[index]!, index };
}

export interface PromotionFacts {
  age: number;
  attendancePct: number | null;
  monthsInStage: number;
  /** Latest norm percentile per test; missing / null = not tested. */
  percentiles: Readonly<Record<string, number | null>>;
  overall: number | null;
  recommended: boolean;
}

export interface CriterionCheck {
  key: string;
  label: string;
  /** null = no data yet (counts as not met). */
  met: boolean | null;
  detail: string;
}

export interface PromotionEvaluation {
  eligible: boolean;
  checks: CriterionCheck[];
  metCount: number;
}

/**
 * Checks each criterion of the *current* stage against the athlete's facts. Missing data
 * never passes: an untested athlete isn't promoted on a test criterion.
 */
export function evaluatePromotion(
  criteria: PromotionCriteria,
  facts: PromotionFacts,
  testLabel: (key: string) => string = (k) => k,
): PromotionEvaluation {
  const checks: CriterionCheck[] = [];
  if (criteria.minAge !== undefined)
    checks.push({
      key: "age",
      label: `Age ${criteria.minAge}+`,
      met: facts.age >= criteria.minAge,
      detail: `${facts.age} years`,
    });
  if (criteria.minMonthsInStage !== undefined)
    checks.push({
      key: "tenure",
      label: `${criteria.minMonthsInStage}+ months in stage`,
      met: facts.monthsInStage >= criteria.minMonthsInStage,
      detail: `${facts.monthsInStage} months`,
    });
  if (criteria.minAttendancePct !== undefined)
    checks.push({
      key: "attendance",
      label: `Attendance ${criteria.minAttendancePct}%+`,
      met: facts.attendancePct === null ? null : facts.attendancePct >= criteria.minAttendancePct,
      detail: facts.attendancePct === null ? "No sessions recorded" : `${facts.attendancePct}%`,
    });
  for (const tc of criteria.tests ?? []) {
    const p = facts.percentiles[tc.testKey];
    checks.push({
      key: `test:${tc.testKey}`,
      label: `${testLabel(tc.testKey)} ≥ P${tc.minPercentile}`,
      met: p === null || p === undefined ? null : p >= tc.minPercentile,
      detail: p === null || p === undefined ? "Not tested" : `P${p}`,
    });
  }
  if (criteria.minOverall !== undefined)
    checks.push({
      key: "overall",
      label: `Card overall ${criteria.minOverall}+`,
      met: facts.overall === null ? null : facts.overall >= criteria.minOverall,
      detail: facts.overall === null ? "Not assessed" : String(facts.overall),
    });
  if (criteria.coachRecommendation)
    checks.push({
      key: "recommendation",
      label: "Coach recommendation",
      met: facts.recommended,
      detail: facts.recommended ? "Recommended" : "Not yet recommended",
    });
  const metCount = checks.filter((c) => c.met === true).length;
  return { eligible: checks.length > 0 && metCount === checks.length, checks, metCount };
}

export type PromotionConfidence = "high" | "medium" | "low";

export interface PromotionConfidenceView {
  /** How much of the recommendation rests on data rather than gaps (plan §32). */
  level: PromotionConfidence;
  /** Criteria with data (met or not). */
  evidence: number;
  total: number;
  met: number;
  /** Labels of the criteria with no data yet: the explanation of a lower confidence. */
  missing: string[];
}

/**
 * Confidence in a promotion recommendation: high when every criterion has data, medium when at
 * least half do, low otherwise (or with no criteria at all). Eligibility stays `evaluatePromotion`'s.
 */
export function promotionConfidence(e: PromotionEvaluation): PromotionConfidenceView {
  const total = e.checks.length;
  const missing = e.checks.filter((c) => c.met === null).map((c) => c.label);
  const evidence = total - missing.length;
  const level: PromotionConfidence =
    total > 0 && evidence === total
      ? "high"
      : total > 0 && evidence * 2 >= total
        ? "medium"
        : "low";
  return { level, evidence, total, met: e.metCount, missing };
}

// --- scouting ---------------------------------------------------------------------------------

export type ScoutingVisibility = "private" | "coaches" | "panel";

export const SCOUTING_VISIBILITY_LABEL: Readonly<Record<ScoutingVisibility, string>> = {
  private: "Only me",
  coaches: "Coaching staff with scouting access",
  panel: "Pathway panel only",
};

/** An external player the academy is watching (not an athlete yet). Minimal data only. */
export interface Prospect {
  id: Id<"prospect">;
  firstName: string;
  lastName: string;
  /** Year of birth only — enough for an age group, no full date of birth. */
  birthYear: number | null;
  sportKey: SportKey;
  currentClub: string | null;
  position: string | null;
  /** Parent / guardian contact for a trial invite. */
  contactName: string | null;
  contactEmail: string | null;
  createdAt: Iso;
  createdBy: Id<"user">;
}

export type ScoutingSubject =
  | { kind: "athlete"; athleteId: Id<"athlete"> }
  | { kind: "prospect"; prospectId: Id<"prospect"> };

export interface ScoutingNote {
  id: Id<"scoutingNote">;
  subject: ScoutingSubject;
  authorUserId: Id<"user">;
  visibility: ScoutingVisibility;
  /** 1–5 potential rating. */
  rating: number;
  tags: readonly string[];
  body: string;
  /** The fixture / event the player was watched at, if any. */
  context: string | null;
  createdAt: Iso;
}

export interface ScoutingViewer {
  userId: string;
  /** Holds `scouting.read` (coaching staff with scouting access). */
  canReadShared: boolean;
  /** Sits on the pathway panel (`scouting.panel`). */
  isPanel: boolean;
}

/** The one visibility rule for scouting notes. Guardians and athletes never qualify. */
export function canReadScoutingNote(
  note: Pick<ScoutingNote, "authorUserId" | "visibility">,
  viewer: ScoutingViewer | null,
): boolean {
  if (!viewer) return false;
  if (note.authorUserId === viewer.userId) return true;
  if (note.visibility === "private") return false;
  if (note.visibility === "panel") return viewer.isPanel;
  return viewer.canReadShared || viewer.isPanel;
}

export function validateScoutingNote(input: {
  rating: number;
  body: string;
  visibility: string;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5)
    errors.rating = "Rate potential from 1 to 5";
  if (input.body.trim().length < 3) errors.body = "Write at least a few words";
  if (input.body.length > 4000) errors.body = "Keep notes under 4,000 characters";
  if (!["private", "coaches", "panel"].includes(input.visibility))
    errors.visibility = "Choose who can read this note";
  return errors;
}

export interface WatchListEntry {
  subject: ScoutingSubject;
  addedBy: Id<"user">;
  addedAt: Iso;
  note: string | null;
}

export interface WatchList {
  id: Id<"watchList">;
  name: string;
  sportKey: SportKey | null;
  ownerUserId: Id<"user">;
  /** `private` = the owner only; `coaches` = everyone with scouting access. */
  visibility: "private" | "coaches";
  entries: readonly WatchListEntry[];
  updatedAt: Iso;
}

export function canReadWatchList(
  list: Pick<WatchList, "ownerUserId" | "visibility">,
  viewer: ScoutingViewer | null,
): boolean {
  if (!viewer) return false;
  if (list.ownerUserId === viewer.userId) return true;
  return list.visibility === "coaches" && (viewer.canReadShared || viewer.isPanel);
}

export const sameSubject = (a: ScoutingSubject, b: ScoutingSubject) =>
  a.kind === b.kind &&
  (a.kind === "athlete"
    ? a.athleteId === (b as { athleteId: string }).athleteId
    : a.prospectId === (b as { prospectId: string }).prospectId);

/** Why a trial invite can't be sent, or null. */
export function checkTrialInvite(
  prospect: Pick<Prospect, "contactEmail" | "birthYear">,
  trialOn: IsoDate | null,
  today: IsoDate,
): string | null {
  if (!prospect.contactEmail) return "Add a parent or guardian email before inviting to a trial";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(prospect.contactEmail))
    return "The contact email looks wrong";
  if (trialOn && trialOn < today) return "Pick a trial date in the future";
  return null;
}
