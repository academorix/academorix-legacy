/**
 * Safeguarding by design: the "I'm concerned" button opens a case routed to the
 * Designated Safeguarding Lead (DSL). Cases are restricted — only the DSL rota
 * and explicitly added people can read them; the person who raised a concern
 * can't read the case back. Notes are append-only.
 */
import type { Id, Iso } from "../ids";

export type ConcernCategory =
  | "welfare"
  | "behaviour"
  | "injury_pattern"
  | "online"
  | "disclosure"
  | "other";

export const CONCERN_CATEGORIES: Record<ConcernCategory, string> = {
  welfare: "Welfare / neglect",
  behaviour: "Adult behaviour",
  injury_pattern: "Unexplained injuries",
  online: "Online safety",
  disclosure: "A child told me something",
  other: "Something else",
};

export type ConcernSeverity = "low" | "medium" | "high" | "immediate_risk";

export const SEVERITY_ORDER: Record<ConcernSeverity, number> = {
  immediate_risk: 0,
  high: 1,
  medium: 2,
  low: 3,
};

/**
 * Hours within which the DSL must triage, by severity: the PLATFORM STANDARD (move 9 of the
 * hardcoded-scan plan) and the longest any deadline may ever be. It is the default of the settings
 * `safeguarding.triage.hours.<severity>` (immediateRisk, high, medium, low): an operator may only
 * shorten it at platform scope and an academy may only shorten it further (stricter-only), never
 * lengthen it. Code that has no academy behind it (or cannot read the settings) uses these numbers.
 */
export const TRIAGE_SLA_HOURS: Record<ConcernSeverity, number> = {
  immediate_risk: 1,
  high: 24,
  medium: 72,
  low: 168,
};

/** The hours that apply: one per severity. */
export type TriageHours = Readonly<Record<ConcernSeverity, number>>;

/** The severities, in the order of `TRIAGE_SLA_HOURS` (most urgent first). */
export const TRIAGE_SEVERITIES: readonly ConcernSeverity[] = [
  "immediate_risk",
  "high",
  "medium",
  "low",
];

/** The shortest triage time any scope may set, in hours. The longest is the code's standard. */
export const TRIAGE_HOURS_MIN = 1;

/** The setting key of a severity's triage hours. */
export const triageHoursKey = (s: ConcernSeverity): string =>
  `safeguarding.triage.hours.${s === "immediate_risk" ? "immediateRisk" : s}`;

export const TRIAGE_HOURS_KEYS: readonly string[] = TRIAGE_SEVERITIES.map(triageHoursKey);

/** A whole number of hours from `TRIAGE_HOURS_MIN` to `max`. */
export const isTriageHours = (v: unknown, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= TRIAGE_HOURS_MIN && v <= max;

/**
 * The triage hours that apply to an academy, from the platform value and the academy's own value
 * (each as the settings service returned it, or undefined). Each may only tighten: the platform
 * value counts only when it is not above the code's standard, and the academy's only when it is not
 * above the platform's. Anything else (longer, not a whole number of hours, below the minimum) is
 * ignored, so neither an operator nor a bad stored value can ever lengthen a deadline.
 */
export function triageHoursFrom(
  platform: Readonly<Record<string, unknown>> | null | undefined,
  tenant: Readonly<Record<string, unknown>> | null | undefined,
): TriageHours {
  const out: Record<ConcernSeverity, number> = { ...TRIAGE_SLA_HOURS };
  for (const severity of TRIAGE_SEVERITIES) {
    const key = triageHoursKey(severity);
    const code = TRIAGE_SLA_HOURS[severity];
    const set = platform?.[key];
    const standard = isTriageHours(set, code) ? set : code;
    const own = tenant?.[key];
    out[severity] = isTriageHours(own, standard) ? own : standard;
  }
  return out;
}

export type SafeguardingStatus = "new" | "triage" | "investigating" | "referred" | "closed";

export const SAFEGUARDING_TRANSITIONS: Record<SafeguardingStatus, readonly SafeguardingStatus[]> = {
  new: ["triage", "referred"],
  triage: ["investigating", "referred", "closed"],
  investigating: ["referred", "closed"],
  referred: ["investigating", "closed"],
  closed: ["investigating"],
};

export interface SafeguardingNote {
  at: Iso;
  by: Id<"user">;
  byName: string;
  text: string;
  /** A status change recorded with this note. */
  status: SafeguardingStatus | null;
}

export interface SafeguardingCase {
  id: string; // sgc_…
  reference: string; // SG-2026-014
  athleteId: Id<"athlete">;
  category: ConcernCategory;
  severity: ConcernSeverity;
  summary: string;
  raisedBy: Id<"user">;
  raisedAt: Iso;
  status: SafeguardingStatus;
  assignedTo: Id<"user"> | null;
  /** Extra readers beyond the DSL rota (e.g. the head of the branch). */
  restrictedTo: readonly Id<"user">[];
  notes: readonly SafeguardingNote[];
  closedAt: Iso | null;
}

export interface SafeguardingRota {
  /** The lead and deputies — the only default readers. */
  dslUserIds: readonly Id<"user">[];
}

export function canReadCase(
  userId: string,
  c: Pick<SafeguardingCase, "restrictedTo" | "assignedTo">,
  rota: SafeguardingRota,
): boolean {
  return (
    rota.dslUserIds.includes(userId as Id<"user">) ||
    c.assignedTo === userId ||
    c.restrictedTo.includes(userId as Id<"user">)
  );
}

export function checkSafeguardingTransition(
  from: SafeguardingStatus,
  to: SafeguardingStatus,
  note: string,
): string | null {
  if (!SAFEGUARDING_TRANSITIONS[from].includes(to)) return `A ${from} case can't move to ${to}`;
  if ((to === "closed" || to === "referred") && note.trim().length < 10)
    return to === "closed" ? "Record the outcome before closing" : "Record who it was referred to";
  return null;
}

export function validateConcern(input: {
  summary: string;
  category: ConcernCategory;
  severity: ConcernSeverity;
}): string | null {
  if (!(input.category in CONCERN_CATEGORIES)) return "Choose what the concern is about";
  if (!(input.severity in SEVERITY_ORDER)) return "Choose how urgent it is";
  if (input.summary.trim().length < 10)
    return "Describe what you saw or heard (at least a sentence)";
  return null;
}

export function triageDueAt(
  c: Pick<SafeguardingCase, "raisedAt" | "severity">,
  hours: TriageHours = TRIAGE_SLA_HOURS,
): Iso {
  return new Date(new Date(c.raisedAt).getTime() + hours[c.severity] * 3_600_000).toISOString();
}

export function isOverdue(
  c: Pick<SafeguardingCase, "raisedAt" | "severity" | "status">,
  now: Date,
  hours: TriageHours = TRIAGE_SLA_HOURS,
): boolean {
  return c.status === "new" && now.toISOString() > triageDueAt(c, hours);
}

/** The DSL queue: open cases, most severe first, then oldest first. */
export function dslQueue<C extends Pick<SafeguardingCase, "status" | "severity" | "raisedAt">>(
  cases: readonly C[],
): C[] {
  return cases
    .filter((c) => c.status !== "closed")
    .sort(
      (a, b) =>
        SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
        a.raisedAt.localeCompare(b.raisedAt),
    );
}

export function caseReference(year: number, seq: number): string {
  return `SG-${year}-${String(seq).padStart(3, "0")}`;
}
