/*
 * Report an incident (R1-58): the steps and their rules, pure. The same rules as the domain's
 * `validateIncidentDraft` (the server re-checks), cut by step so a person on a phone, pitch-side,
 * is told what is missing on the step they are on and not after the last one.
 */

export const REPORT_STEPS = ["who", "what", "care"] as const;
export type ReportStep = (typeof REPORT_STEPS)[number];

export type ReportKind = "injury" | "illness" | "behaviour" | "near_miss" | "other";

export interface ReportValues {
  athleteId: string | null;
  kind: ReportKind | null;
  /** Local calendar day, YYYY-MM-DD. */
  day: string;
  /** Local time, HH:MM. */
  time: string;
  location: string;
  bodyPart: string;
  description: string;
  firstAidGiven: string;
  suspectedConcussion: boolean;
  outcome: string;
}

export type ReportField = keyof ReportValues | "when";

/** Keys the screen turns into sentences. */
export type ReportError =
  | "athlete"
  | "kind"
  | "when"
  | "future"
  | "description"
  | "bodyPart"
  | "firstAid"
  | "concussionKind";

export const MIN_DESCRIPTION = 15;

export function emptyReport(now: Date): ReportValues {
  const p = (n: number) => String(n).padStart(2, "0");
  return {
    athleteId: null,
    kind: null,
    day: `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`,
    time: `${p(now.getHours())}:${p(now.getMinutes())}`,
    location: "",
    bodyPart: "",
    description: "",
    firstAidGiven: "",
    suspectedConcussion: false,
    outcome: "",
  };
}

/** The moment as an ISO string, or null when the day or time is not a real one. */
export function occurredAtOf(v: Pick<ReportValues, "day" | "time">): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.day) || !/^\d{2}:\d{2}$/.test(v.time)) return null;
  const d = new Date(`${v.day}T${v.time}`);
  if (Number.isNaN(d.getTime())) return null;
  // An impossible day (2026-02-31) rolls over to another date: refuse it rather than send that.
  const p = (n: number) => String(n).padStart(2, "0");
  const same = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  return same === `${v.day}T${v.time}` ? d.toISOString() : null;
}

export function stepErrors(
  step: ReportStep,
  v: ReportValues,
  now: Date,
): Partial<Record<ReportField, ReportError>> {
  const e: Partial<Record<ReportField, ReportError>> = {};
  if (step === "who") {
    if (!v.athleteId) e.athleteId = "athlete";
    if (!v.kind) e.kind = "kind";
    const at = occurredAtOf(v);
    if (!at) e.when = "when";
    else if (at > now.toISOString()) e.when = "future";
  }
  if (step === "what") {
    if (v.description.trim().length < MIN_DESCRIPTION) e.description = "description";
    if (v.kind === "injury" && !v.bodyPart.trim()) e.bodyPart = "bodyPart";
    if (v.suspectedConcussion && v.kind !== "injury") e.suspectedConcussion = "concussionKind";
  }
  if (step === "care") {
    if (!v.firstAidGiven.trim()) e.firstAidGiven = "firstAid";
  }
  return e;
}

/** The first step that still has something missing, or null when the report can be sent. */
export function firstBlockedStep(v: ReportValues, now: Date): ReportStep | null {
  return REPORT_STEPS.find((s) => Object.keys(stepErrors(s, v, now)).length > 0) ?? null;
}

export interface ReportDraftOut {
  athleteId: string;
  eventId: null;
  kind: ReportKind;
  occurredAt: string;
  location: string;
  bodyPart: string | null;
  description: string;
  firstAidGiven: string;
  suspectedConcussion: boolean;
  outcome: string;
}

/** What the server is sent. Null while something is missing (it never sends a half report). */
export function toDraft(v: ReportValues, now: Date): ReportDraftOut | null {
  if (firstBlockedStep(v, now) !== null) return null;
  const at = occurredAtOf(v);
  if (!at || !v.athleteId || !v.kind) return null;
  return {
    athleteId: v.athleteId,
    eventId: null,
    kind: v.kind,
    occurredAt: at,
    location: v.location.trim(),
    bodyPart: v.bodyPart.trim() || null,
    description: v.description.trim(),
    firstAidGiven: v.firstAidGiven.trim(),
    suspectedConcussion: v.suspectedConcussion,
    outcome: v.outcome.trim(),
  };
}

export type FollowUp = "guardian_sign_off" | "return_to_play" | "injury_record";

/**
 * What sending sets in motion, said before it is sent (the family is told, so this is people):
 * the guardian is asked to sign off; a suspected concussion starts a return-to-play plan; an
 * injury can be recorded on the medical page by staff who may.
 */
export function followUps(v: Pick<ReportValues, "kind" | "suspectedConcussion">): FollowUp[] {
  const out: FollowUp[] = ["guardian_sign_off"];
  if (v.suspectedConcussion) out.push("return_to_play");
  if (v.kind === "injury") out.push("injury_record");
  return out;
}

export function isDirty(v: ReportValues, start: ReportValues): boolean {
  return (
    v.day !== start.day ||
    v.time !== start.time ||
    v.athleteId !== start.athleteId ||
    v.kind !== start.kind ||
    v.location !== "" ||
    v.bodyPart !== "" ||
    v.description !== "" ||
    v.firstAidGiven !== "" ||
    v.outcome !== "" ||
    v.suspectedConcussion
  );
}
