/**
 * Incident / injury reports with the parent's sign-off, and the graduated
 * concussion return-to-play protocol. A suspected concussion starts a
 * return-to-play plan; the athlete can't play until it completes with a
 * medical clearance.
 */
import type { Id, Iso } from "../ids";

export type IncidentKind = "injury" | "illness" | "behaviour" | "near_miss" | "other";

export const INCIDENT_KIND_LABELS: Record<IncidentKind, string> = {
  injury: "Injury",
  illness: "Illness",
  behaviour: "Behaviour",
  near_miss: "Near miss",
  other: "Other",
};

/** Every incident kind, in catalogue order. */
export const INCIDENT_KINDS = Object.keys(INCIDENT_KIND_LABELS) as readonly IncidentKind[];

/**
 * The safeguarding minimum of incident kinds (ACA-2708, carried from ACA-1938): an injury starts
 * the parent's sign-off and, for a suspected concussion, the return-to-play plan; an illness is the
 * other thing a coach must always be able to record about a child; "other" is the catch-all, so a
 * report never lacks a kind. No setting, at any scope, can switch them off.
 */
export const SAFEGUARDING_INCIDENT_KINDS: readonly IncidentKind[] = ["injury", "illness", "other"];

/** The kinds an academy (or Ops, for every academy) may switch off: all but the minimum. */
export const HIDEABLE_INCIDENT_KINDS: readonly IncidentKind[] = INCIDENT_KINDS.filter(
  (k) => !SAFEGUARDING_INCIDENT_KINDS.includes(k),
);

/**
 * The switched-off kinds out of a stored `incidents.hiddenKinds` value: known, hideable kinds only,
 * no repeats, never one of the safeguarding minimum.
 *
 * @param raw - The stored value (anything; a non-list hides nothing).
 * @returns The kinds a new report may not use, in catalogue order.
 */
export function hiddenIncidentKindsFrom(raw: unknown): IncidentKind[] {
  if (!Array.isArray(raw)) return [];
  return HIDEABLE_INCIDENT_KINDS.filter((k) => raw.includes(k));
}

/**
 * The incident kinds a report form offers: every kind less the academy's switched-off ones. The
 * safeguarding minimum is always offered, so the answer is never empty.
 *
 * @param hiddenRaw - The academy's stored `incidents.hiddenKinds` (anything).
 * @returns The kinds to offer, in catalogue order.
 */
export function offeredIncidentKinds(hiddenRaw: unknown = []): IncidentKind[] {
  const gone = new Set<IncidentKind>(hiddenIncidentKindsFrom(hiddenRaw));
  return INCIDENT_KINDS.filter((k) => !gone.has(k));
}

/**
 * Whether a new report of `kind` is refused because the academy switched the kind off. An unknown
 * kind is not "off" here (the report's own check refuses it).
 *
 * @param kind - The kind asked for.
 * @param hiddenRaw - The academy's stored `incidents.hiddenKinds`.
 */
export const isIncidentKindOff = (kind: string, hiddenRaw: unknown): boolean =>
  (hiddenIncidentKindsFrom(hiddenRaw) as readonly string[]).includes(kind);

/**
 * The settings registry's check on `incidents.hiddenKinds`: a list of distinct kinds an academy may
 * switch off. Naming one of the safeguarding minimum is refused, at every scope.
 *
 * @param v - The value being written.
 * @returns Why it is refused, or null when it is valid.
 */
export function incidentKindsHiddenProblem(v: unknown): string | null {
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string"))
    return "Choose from the kinds listed";
  if (v.some((x) => (SAFEGUARDING_INCIDENT_KINDS as readonly string[]).includes(x as string)))
    return "Injury, illness and other can never be switched off";
  if (v.some((x) => !(HIDEABLE_INCIDENT_KINDS as readonly string[]).includes(x as string)))
    return "Choose from the kinds listed";
  return new Set(v).size === v.length ? null : "Each kind only once";
}

export type IncidentStatus = "awaiting_sign_off" | "signed_off" | "disputed";

export interface IncidentReport {
  id: string; // inc_…
  athleteId: Id<"athlete">;
  eventId: Id<"event"> | null;
  kind: IncidentKind;
  occurredAt: Iso;
  location: string;
  bodyPart: string | null;
  description: string;
  firstAidGiven: string;
  suspectedConcussion: boolean;
  /** Collected by / sent home / hospital. */
  outcome: string;
  reportedBy: Id<"user">;
  reportedByName: string;
  reportedAt: Iso;
  status: IncidentStatus;
  signOff: {
    by: Id<"user">;
    byName: string;
    at: Iso;
    agreed: boolean;
    comment: string | null;
  } | null;
}

export type IncidentDraft = Pick<
  IncidentReport,
  | "athleteId"
  | "eventId"
  | "kind"
  | "occurredAt"
  | "location"
  | "bodyPart"
  | "description"
  | "firstAidGiven"
  | "suspectedConcussion"
  | "outcome"
>;

export function validateIncidentDraft(d: IncidentDraft, now: Date): string | null {
  if (!(d.kind in INCIDENT_KIND_LABELS)) return "Choose what happened";
  if (Number.isNaN(Date.parse(d.occurredAt))) return "When did it happen?";
  if (d.occurredAt > now.toISOString()) return "An incident can't be in the future";
  if (d.description.trim().length < 15) return "Describe what happened (at least a sentence)";
  if (d.kind === "injury" && !d.bodyPart?.trim()) return "Which part of the body was hurt?";
  if (!d.firstAidGiven.trim()) return 'Record the first aid given, or "none"';
  if (d.suspectedConcussion && d.kind !== "injury")
    return "A suspected concussion is recorded as an injury";
  return null;
}

/** Only a guardian of the athlete signs off, once; disagreeing needs a comment. */
export function checkSignOff(
  r: Pick<IncidentReport, "status">,
  input: { isGuardian: boolean; agreed: boolean; comment: string | null },
): string | null {
  if (!input.isGuardian) return "Only the athlete's guardian can sign off this report";
  if (r.status !== "awaiting_sign_off") return "This report is already signed off";
  if (!input.agreed && (input.comment ?? "").trim().length < 5)
    return "Tell us what's not right in the report";
  return null;
}

// --- concussion return to play -------------------------------------------------------

export type RtpStage =
  | "rest"
  | "light_activity"
  | "aerobic"
  | "sport_specific"
  | "non_contact_training"
  | "full_contact"
  | "return_to_play";

export const RTP_STAGES: readonly { stage: RtpStage; label: string; detail: string }[] = [
  {
    stage: "rest",
    label: "Relative rest",
    detail: "24–48 hours of rest; daily activities that don't worsen symptoms.",
  },
  {
    stage: "light_activity",
    label: "Light activity",
    detail: "Walking, light jogging — no resistance training.",
  },
  {
    stage: "aerobic",
    label: "Aerobic exercise",
    detail: "Moderate cardio; stop if symptoms return.",
  },
  {
    stage: "sport_specific",
    label: "Sport-specific drills",
    detail: "Individual drills, no head-impact risk.",
  },
  {
    stage: "non_contact_training",
    label: "Non-contact training",
    detail: "Full training without contact.",
  },
  {
    stage: "full_contact",
    label: "Full contact practice",
    detail: "Only after written medical clearance.",
  },
  { stage: "return_to_play", label: "Return to play", detail: "Normal match play." },
];

/** Minimum hours at a stage before moving on, with no symptoms. */
export const RTP_MIN_HOURS_PER_STAGE = 24;

export interface RtpPlan {
  incidentId: string;
  athleteId: Id<"athlete">;
  startedAt: Iso;
  completed: readonly { stage: RtpStage; at: Iso; by: Id<"user"> }[];
  medicalClearance: { by: string; at: Iso; reference: string } | null;
}

export interface RtpStatus {
  current: RtpStage;
  index: number;
  canAdvance: boolean;
  blockedReason: string | null;
  cleared: boolean;
  /** When the current stage's minimum time is up. */
  nextEligibleAt: Iso;
  /**
   * The stage the athlete moves to on the next advance (the confirm names it), or null when the
   * next advance is the last one or the plan is complete.
   */
  nextStage: RtpStage | null;
  /**
   * The next advance completes the protocol and clears the athlete to play (CN-24): the server's
   * flag, so the confirm says "cleared" and who is told without counting stages on the client.
   */
  clearsOnAdvance: boolean;
}

/** Who hears a return-to-play step or a clearance (a status word only; see safety rtp-notices). */
export const RTP_NOTICE_AUDIENCE = ["guardians", "team_coaches"] as const;

export function rtpStatus(p: RtpPlan, now: Date): RtpStatus {
  const index = Math.min(p.completed.length, RTP_STAGES.length - 1);
  const current = RTP_STAGES[index]!.stage;
  const since = p.completed.length ? p.completed[p.completed.length - 1]!.at : p.startedAt;
  const nextEligibleAt = new Date(
    new Date(since).getTime() + RTP_MIN_HOURS_PER_STAGE * 3_600_000,
  ).toISOString();
  const cleared = p.completed.length >= RTP_STAGES.length;
  let blockedReason: string | null = null;
  if (cleared) blockedReason = "Protocol complete";
  else if (now.toISOString() < nextEligibleAt)
    blockedReason = "At least 24 hours symptom-free at each stage";
  else if (current === "full_contact" && !p.medicalClearance)
    blockedReason = "Full contact needs written medical clearance";
  return {
    current,
    index,
    canAdvance: blockedReason === null,
    blockedReason,
    cleared,
    nextEligibleAt,
    nextStage: cleared ? null : (RTP_STAGES[index + 1]?.stage ?? null),
    clearsOnAdvance: !cleared && index === RTP_STAGES.length - 1,
  };
}

export function isRtpStage(v: string): v is RtpStage {
  return RTP_STAGES.some((s) => s.stage === v);
}

/** Where a plan stands now, for a refused stale advance. */
export interface RtpStaleAdvance {
  /** The stage in progress now (the last stage when `cleared`). */
  now: RtpStage;
  cleared: boolean;
}

/**
 * A stale advance (lead ruling 20 Nov, CN-24): the caller confirmed moving the athlete on from
 * `fromStage`, but someone else moved the plan first. Answers where the plan stands now, or null
 * when the caller's view is still current. Two coaches pressing "advance" on the same screen must
 * never skip a stage between them.
 */
export function rtpStaleAdvance(
  p: RtpPlan,
  fromStage: RtpStage,
  now: Date,
): RtpStaleAdvance | null {
  const s = rtpStatus(p, now);
  if (!s.cleared && s.current === fromStage) return null;
  return { now: s.current, cleared: s.cleared };
}

/**
 * The refusal's words (lead ruling 20 Nov: name the stage; when the plan is complete, say the
 * athlete is cleared). English server copy; clients show their own translation by code.
 */
export function rtpStaleAdvanceMessage(x: RtpStaleAdvance): string {
  if (x.cleared)
    return "Another coach already cleared this child to play; refresh to see the latest.";
  const label = RTP_STAGES.find((s) => s.stage === x.now)?.label ?? x.now;
  return `Another coach already moved this child to "${label}"; refresh to see the latest.`;
}

export function advanceRtp(p: RtpPlan, by: Id<"user">, now: Date): RtpPlan {
  const s = rtpStatus(p, now);
  if (!s.canAdvance) throw new Error(s.blockedReason ?? "Can't advance");
  return { ...p, completed: [...p.completed, { stage: s.current, at: now.toISOString(), by }] };
}

/** An athlete with an unfinished return-to-play plan is unavailable for selection. */
export function isClearedToPlay(plans: readonly RtpPlan[], athleteId: string): boolean {
  return plans
    .filter((p) => p.athleteId === athleteId)
    .every((p) => p.completed.length >= RTP_STAGES.length);
}
