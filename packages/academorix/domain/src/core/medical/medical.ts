/**
 * Medical & clearances (M11). Special-category data.
 *
 * - The **medical profile** extends safety's `MedicalCard` (allergies, conditions,
 *   medication, emergency contacts, blood type) with immunisations and an emergency plan,
 *   plus clinical notes only medical staff see.
 * - **Clearances**: a pre-participation clearance (valid for 12 months by default) feeds
 *   athlete eligibility (`MedicalClearance`); a return-to-play clearance closes an injury.
 * - **Injury status** for Coach Studio: `injured` while an injury is open, `cleared` for
 *   a short window after a return-to-play clearance, otherwise `available`.
 * - **Access** (`medicalProfileAccess`) reuses safety's `medicalAccess` on-duty window:
 *   guardians and medical staff read the full profile, an adult athlete their own, an
 *   on-duty coach only the emergency subset inside the session window, anyone holding the
 *   status permission only the status word. Owner / admin get no special reach — the
 *   profile permission is restricted. Every read is audited by the caller.
 */
import type { MedicalClearance } from "../people/athletes";
import { dueExpiryReminder } from "../documents/reminders";
import { notificationIntent, staffIntents, type NotificationIntent } from "../comms/notifications";
import type { Id, Iso, IsoDate } from "../ids";
import type { Role } from "../people/people";
import {
  cardForScope,
  contactsForDuty,
  medicalAccess,
  type DutySession,
  type MedicalAccessDecision,
  type MedicalCard,
  type MedicalCardScope,
} from "../safety/medical";

// --- profile -----------------------------------------------------------------------------

export interface Immunisation {
  name: string;
  /** Date given; null when only "up to date" is known. */
  givenOn: IsoDate | null;
  /** Booster / next dose due. */
  dueOn: IsoDate | null;
}

export interface EmergencyPlan {
  /** One line the coach reads first ("Asthma — reliever inhaler in the bag's side pocket"). */
  summary: string;
  /** What to do, in order. */
  steps: readonly string[];
  /** Nearest hospital / clinic preference. */
  hospital: string | null;
}

export interface MedicalProfileExtension {
  athleteId: Id<"athlete">;
  immunisations: readonly Immunisation[];
  emergencyPlan: EmergencyPlan | null;
  /** Clinical notes: medical staff only — never shown to coaches or families. */
  clinicalNotes: string;
  updatedAt: Iso;
  updatedBy: Id<"user">;
}

/** The whole profile: the safety card + the medical extension. */
export interface MedicalProfile {
  card: Omit<MedicalCard, "athleteId" | "updatedAt" | "updatedBy" | "version">;
  immunisations: readonly Immunisation[];
  emergencyPlan: EmergencyPlan | null;
  clinicalNotes: string;
  /** Optimistic-lock version of immunisations, plan and clinical notes (0 before the first save). */
  version: number;
  /** The card's own version, for a save that also sends the card. */
  cardVersion: number;
}

export function validateImmunisations(list: readonly Immunisation[]): string | null {
  for (const i of list) {
    if (!i.name.trim()) return "Name every immunisation";
    if (i.givenOn && i.dueOn && i.dueOn < i.givenOn)
      return `The next dose of ${i.name} can't be due before it was given`;
  }
  return null;
}

export function validateEmergencyPlan(p: EmergencyPlan | null): string | null {
  if (!p) return null;
  if (p.summary.trim().length < 5) return "Summarise the emergency plan in a line";
  if (p.summary.trim().length > 200) return "Keep the plan summary under 200 characters";
  if (p.steps.length === 0 || p.steps.every((s) => !s.trim()))
    return "List at least one step to take";
  if (p.steps.length > 10) return "Keep the plan to 10 steps";
  return null;
}

/** Immunisations due within 30 days or overdue — for the medical team's list. */
export function immunisationsDue(list: readonly Immunisation[], today: IsoDate): Immunisation[] {
  const soon = new Date(`${today}T00:00:00Z`);
  soon.setUTCDate(soon.getUTCDate() + 30);
  const limit = soon.toISOString().slice(0, 10);
  return list.filter((i) => i.dueOn !== null && i.dueOn <= limit);
}

// --- clearances + injuries ---------------------------------------------------------------

export type ClearanceKind = "pre_participation" | "return_to_play";
export type ClearanceOutcome = "cleared" | "cleared_with_restrictions" | "not_cleared";

export const CLEARANCE_KINDS: Record<ClearanceKind, { label: string; validMonths: number | null }> =
  {
    pre_participation: { label: "Pre-participation", validMonths: 12 },
    return_to_play: { label: "Return to play", validMonths: null },
  };

export const CLEARANCE_OUTCOMES: Record<ClearanceOutcome, string> = {
  cleared: "Cleared",
  cleared_with_restrictions: "Cleared with restrictions",
  not_cleared: "Not cleared",
};

export interface Clearance {
  id: Id<"clearance">;
  athleteId: Id<"athlete">;
  kind: ClearanceKind;
  outcome: ClearanceOutcome;
  /** Words a coach may see ("No contact drills for 2 weeks"); never a diagnosis. */
  restrictions: string | null;
  issuedOn: IsoDate;
  expiresOn: IsoDate | null;
  /** The clinician (medical staff user) and an external reference (clinic letter no.). */
  issuedBy: Id<"user">;
  reference: string | null;
  /** Return-to-play: the injury it closes. */
  injuryId: Id<"injury"> | null;
  recordedAt: Iso;
}

export interface Injury {
  id: Id<"injury">;
  athleteId: Id<"athlete">;
  /** Coach-safe label ("Ankle", "Head knock") — detail stays in clinical notes. */
  label: string;
  occurredOn: IsoDate;
  /** The safety incident report it came from, when there was one. */
  incidentId: string | null;
  status: "open" | "resolved";
  resolvedBy: Id<"clearance"> | null;
  resolvedOn: IsoDate | null;
  recordedBy: Id<"user">;
}

export interface ClearanceDraft {
  kind: ClearanceKind;
  outcome: ClearanceOutcome;
  restrictions?: string | null;
  issuedOn: IsoDate;
  expiresOn?: IsoDate | null;
  reference?: string | null;
  injuryId?: Id<"injury"> | null;
}

export function defaultExpiry(kind: ClearanceKind, issuedOn: IsoDate): IsoDate | null {
  const months = CLEARANCE_KINDS[kind].validMonths;
  const d = new Date(`${issuedOn}T00:00:00Z`);
  // A half-typed date is Invalid Date, whose toISOString throws; validateClearance reports it.
  if (months === null || Number.isNaN(d.getTime())) return null;
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

export function validateClearance(
  d: ClearanceDraft,
  today: IsoDate,
  openInjuries: readonly Pick<Injury, "id">[],
): string | null {
  if (!(d.kind in CLEARANCE_KINDS)) return "Choose the clearance type";
  if (!(d.outcome in CLEARANCE_OUTCOMES)) return "Choose the outcome";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.issuedOn)) return "Issue date must be a date (YYYY-MM-DD)";
  if (d.issuedOn > today) return "The clearance date can't be in the future";
  if (d.expiresOn && d.expiresOn <= d.issuedOn) return "Expiry must be after the issue date";
  if (d.outcome === "cleared_with_restrictions" && !d.restrictions?.trim())
    return "Say what the restrictions are";
  if ((d.restrictions?.length ?? 0) > 200) return "Keep restrictions under 200 characters";
  if (d.kind === "return_to_play") {
    if (!d.injuryId) return "Choose the injury this clears";
    if (!openInjuries.some((i) => i.id === d.injuryId)) return "That injury isn't open";
  }
  return null;
}

export function validateInjury(
  d: { label: string; occurredOn: IsoDate },
  today: IsoDate,
): string | null {
  if (d.label.trim().length < 2) return "Name the injury (a body part is enough)";
  if (d.label.trim().length > 60) return "Keep the label short — details go in clinical notes";
  if (d.occurredOn > today) return "The injury date can't be in the future";
  return null;
}

// --- injury lifecycle (row 12.5) -----------------------------------------------------------

/**
 * One step on an injury's recovery timeline. The injury links to safety's incident report by
 * `incidentId` (link, not merge: the incident stays safety's record of what happened, the injury
 * medical's record of the body). `clinical` kinds are diagnosis-level detail — medical staff
 * only, enforced again by a restrictive RLS policy; the rest are coach-safe words.
 */
export const INJURY_ENTRY_KINDS = {
  diagnosis: { label: "Diagnosis", clinical: true },
  treatment: { label: "Treatment", clinical: true },
  media: { label: "Scan / photo", clinical: true },
  restriction: { label: "Restriction", clinical: false },
  progress: { label: "Recovery update", clinical: false },
} as const;
export type InjuryEntryKind = keyof typeof INJURY_ENTRY_KINDS;

export interface InjuryEntry {
  id: Id<"injuryEntry">;
  injuryId: Id<"injury">;
  kind: InjuryEntryKind;
  body: string;
  /** `media` only: a private file slot in platform/files, never a URL. */
  fileId: Id<"file"> | null;
  enteredOn: IsoDate;
  recordedBy: Id<"user">;
  recordedAt: Iso;
}

export interface InjuryEntryDraft {
  kind: string;
  body: string;
  fileId?: string | null;
  enteredOn: IsoDate;
}

export function validateInjuryEntry(
  d: InjuryEntryDraft,
  today: IsoDate,
  injury: Pick<Injury, "occurredOn">,
): string | null {
  if (!(d.kind in INJURY_ENTRY_KINDS)) return "Choose what this update is";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.enteredOn)) return "Date must be a date (YYYY-MM-DD)";
  if (d.enteredOn > today) return "The date can't be in the future";
  if (d.enteredOn < injury.occurredOn) return "The date can't be before the injury";
  if (d.kind === "media" && !d.fileId) return "Attach the scan or photo";
  if (d.kind !== "media" && d.fileId) return "Only a scan / photo update takes a file";
  if (d.kind !== "media" && d.body.trim().length < 2) return "Write the update";
  const max = INJURY_ENTRY_KINDS[d.kind as InjuryEntryKind].clinical ? 2000 : 200;
  if (d.body.length > max) return `Keep it under ${max} characters`;
  return null;
}

/** The timeline a viewer may see: clinical viewers everything, others the coach-safe kinds. */
export function injuryTimeline(entries: readonly InjuryEntry[], clinical: boolean): InjuryEntry[] {
  return entries
    .filter((e) => clinical || !INJURY_ENTRY_KINDS[e.kind].clinical)
    .sort(
      (a, b) => a.enteredOn.localeCompare(b.enteredOn) || a.recordedAt.localeCompare(b.recordedAt),
    );
}

/**
 * The timeline kinds a writer may add: clinical kinds for medical staff (`medical.profile.edit`),
 * coach-safe kinds for clearance managers. `media` needs a file slot, so a form without an
 * uploader passes `withMedia: false`.
 */
export function writableInjuryEntryKinds(
  can: { clinical: boolean; coachSafe: boolean },
  withMedia = true,
): InjuryEntryKind[] {
  return (Object.keys(INJURY_ENTRY_KINDS) as InjuryEntryKind[]).filter(
    (k) =>
      (INJURY_ENTRY_KINDS[k].clinical ? can.clinical : can.coachSafe) &&
      (withMedia || k !== "media"),
  );
}

/**
 * Safety incident reports an injury can link to (link, not merge): the athlete's `injury`
 * reports not already linked to another injury, newest first.
 */
export function linkableIncidents<
  T extends { id: string; kind: string; athleteId: string; occurredAt: Iso },
>(
  incidents: readonly T[],
  athleteId: string,
  injuries: readonly Pick<Injury, "incidentId">[],
): T[] {
  const linked = new Set(injuries.map((i) => i.incidentId).filter(Boolean));
  return incidents
    .filter((i) => i.kind === "injury" && i.athleteId === athleteId && !linked.has(i.id))
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
}

const latest = <T extends { issuedOn: IsoDate; recordedAt: Iso }>(xs: readonly T[]) =>
  [...xs].sort(
    (a, b) => b.issuedOn.localeCompare(a.issuedOn) || b.recordedAt.localeCompare(a.recordedAt),
  )[0];

/**
 * The eligibility input M2 reads: the latest pre-participation clearance decides —
 * cleared (with or without restrictions) and in date = `valid`; not cleared or past its
 * expiry = `expired`; none on record = `unknown`.
 */
export function eligibilityClearance(
  clearances: readonly Clearance[],
  today: IsoDate,
): MedicalClearance {
  const pre = latest(clearances.filter((c) => c.kind === "pre_participation"));
  if (!pre) return "unknown";
  if (pre.outcome === "not_cleared") return "expired";
  if (pre.expiresOn && pre.expiresOn < today) return "expired";
  return "valid";
}

/**
 * Whether one clearance's expiry date has passed on `today` (the day eligibility is read on): sent
 * on every clearance row so no screen decides it from the browser's clock (FU-W9-7). No expiry date
 * never expires; the last day itself is still in date.
 */
export const clearanceExpired = (c: Pick<Clearance, "expiresOn">, today: IsoDate): boolean =>
  c.expiresOn !== null && c.expiresOn < today;

/** A step of the pre-participation clearance lifecycle: a reminder threshold, or the lapse. */
export type ClearanceStep = 30 | 14 | 7 | 0 | "lapsed";

/**
 * What the daily clearance cron owes an athlete today (row 2.55): a reminder 30 / 14 / 7 / 0
 * days before the latest pre-participation clearance expires (once each; a missed run sends only
 * the tightest threshold), then "lapsed" once on the first day it reads `expired`, so the status
 * is republished without a write. `sent` are the steps already handled. A superseded or
 * not-cleared clearance owes nothing.
 */
export function dueClearanceStep(
  clearances: readonly Clearance[],
  today: IsoDate,
  sent: readonly string[],
): ClearanceStep | null {
  const pre = latest(clearances.filter((c) => c.kind === "pre_participation"));
  if (!pre?.expiresOn || pre.outcome === "not_cleared") return null;
  if (pre.expiresOn < today) return sent.includes("lapsed") ? null : "lapsed";
  return dueExpiryReminder(pre.expiresOn, today, sent.map(Number));
}

/**
 * The reminder intents for one threshold: medical staff every time (kind-only copy), the family
 * on the expiry day. No outcome, restriction, diagnosis or child's name — ids and the date only.
 */
export function clearanceReminderIntents(input: {
  clearanceId: string;
  athleteId: string;
  expiresOn: IsoDate;
  step: Exclude<ClearanceStep, "lapsed">;
  staffUserIds: readonly string[];
  familyUserIds: readonly string[];
  at: Iso;
}): NotificationIntent[] {
  const data = { athleteId: input.athleteId, clearanceId: input.clearanceId };
  const staff = staffIntents({
    kind: "clearance_due",
    recordId: `${input.clearanceId}:${input.step}`,
    data,
    recipientUserIds: input.staffUserIds,
    at: input.at,
  });
  if (input.step !== 0) return staff;
  const family = [...new Set(input.familyUserIds)].map((recipientUserId) =>
    notificationIntent("documents", "clearance_expiring", {
      dedupeKey: `clearance_expiring:${input.clearanceId}:${recipientUserId}`,
      recipientUserId,
      athleteId: input.athleteId,
      title: "A medical clearance expires today",
      body: "Book a renewal check so training isn't interrupted.",
      createdAt: input.at,
      data: { ...data, expiresOn: input.expiresOn },
    }),
  );
  return [...staff, ...family];
}

export type InjuryStatus = "available" | "injured" | "cleared";

export const INJURY_STATUS_LABELS: Record<InjuryStatus, string> = {
  available: "Available",
  injured: "Injured",
  cleared: "Cleared to return",
};

/** Days after a return-to-play clearance that the athlete shows as `cleared`. */
export const CLEARED_BADGE_DAYS = 14;

export interface InjuryStatusView {
  status: InjuryStatus;
  /**
   * The injury's label (a diagnosis: medical staff and the family only) or the RTP restrictions.
   * Every status-only wire replaces the label with "Not cleared to play" (medical `listStatus`,
   * ACA-3992); never clinical detail.
   */
  note: string | null;
}

export function injuryStatus(
  injuries: readonly Injury[],
  clearances: readonly Clearance[],
  today: IsoDate,
): InjuryStatusView {
  const open = injuries
    .filter((i) => i.status === "open")
    .sort((a, b) => b.occurredOn.localeCompare(a.occurredOn))[0];
  if (open) return { status: "injured", note: `${open.label} — not cleared to play` };
  const rtp = latest(
    clearances.filter((c) => c.kind === "return_to_play" && c.outcome !== "not_cleared"),
  );
  if (rtp) {
    const since = Math.round(
      (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${rtp.issuedOn}T00:00:00Z`)) / 86_400_000,
    );
    if (since >= 0 && since <= CLEARED_BADGE_DAYS)
      return { status: "cleared", note: rtp.restrictions ?? "Cleared to return to play" };
  }
  return { status: "available", note: null };
}

// --- access -------------------------------------------------------------------------------

/**
 * What a viewer may see of an athlete's medical profile:
 * - `full` — card + immunisations + emergency plan (+ clinical notes for medical staff);
 * - `emergency` — the card and emergency plan only, inside the on-duty window;
 * - `status` — the status words (available / injured / cleared, eligibility);
 * - `none`.
 */
export type MedicalProfileScope = "full" | "emergency" | "status" | "none";

export interface MedicalProfileAccess extends MedicalAccessDecision {
  scope: MedicalProfileScope;
  /** Medical staff only: clinical notes and editing the profile / clearances. */
  clinical: boolean;
}

/** The server-side profile decision: also how much of the card it shows (D6, ACA-2107). */
export interface MedicalProfileDecision extends MedicalProfileAccess {
  /**
   * D6 (ACA-2107): how much of the card the profile shows. Full for medical staff, guardians and
   * adult athletes; for the on-duty coach the whole card only with the guardian's Medical sharing
   * consent, otherwise the emergency information (allergies, emergency contacts; the emergency
   * plan always).
   */
  cardScope: MedicalCardScope;
}

export function medicalProfileAccess(input: {
  viewerUserId: string;
  viewerRoles: readonly Role[];
  isGuardian: boolean;
  /** An adult athlete reading their own profile. */
  isSelfAdult: boolean;
  /** Holds the restricted `medical.profile.read` permission (medical staff). */
  canReadProfile: boolean;
  /** Holds `medical.status.read` (coaches for their teams, console staff). */
  canReadStatus: boolean;
  athleteId: string;
  now: Date;
  sessions: readonly DutySession[];
  /** The guardian's Medical sharing consent is granted (opt-in; D6). */
  medicalSharing: boolean;
}): MedicalProfileDecision {
  if (input.canReadProfile)
    return {
      allowed: true,
      basis: "medical_staff",
      reason: "Medical staff",
      eventId: null,
      window: null,
      scope: "full",
      clinical: true,
      cardScope: "full",
    };
  if (input.isGuardian || input.isSelfAdult)
    return {
      allowed: true,
      basis: "guardian",
      reason: input.isGuardian ? "Your child's medical profile" : "Your medical profile",
      eventId: null,
      window: null,
      scope: "full",
      clinical: false,
      cardScope: "full",
    };
  // Safety's card policy decides the on-duty window. Its `medical` role basis is not used
  // here: the profile needs the restricted permission, never a role name.
  const duty = medicalAccess({
    viewerUserId: input.viewerUserId,
    viewerRoles: input.viewerRoles.filter((r) => r !== "medical"),
    isGuardian: false,
    athleteId: input.athleteId,
    now: input.now,
    sessions: input.sessions,
    medicalSharing: input.medicalSharing,
  });
  if (duty.allowed) return { ...duty, scope: "emergency", clinical: false };
  return {
    ...duty,
    allowed: false,
    scope: input.canReadStatus ? "status" : "none",
    clinical: false,
    cardScope: "none",
  };
}

/** Strip a full profile down to what a scope may see (server-side, before it leaves). */
export function profileForScope(
  p: MedicalProfile,
  access: Pick<MedicalProfileDecision, "scope" | "clinical" | "cardScope">,
): MedicalProfile | null {
  if (access.scope === "full") return access.clinical ? p : { ...p, clinicalNotes: "" };
  if (access.scope === "emergency")
    return {
      // D6: the emergency plan always; the rest of the card only with Medical sharing.
      // ACA-3195: the emergency scope is the on-duty coach, whose screen shows masked numbers.
      card: contactsForDuty(
        cardForScope(p.card, access.cardScope === "full" ? "full" : "emergency")!,
      ),
      emergencyPlan: p.emergencyPlan,
      immunisations: [],
      clinicalNotes: "",
      version: p.version,
      cardVersion: p.cardVersion,
    };
  return null;
}
