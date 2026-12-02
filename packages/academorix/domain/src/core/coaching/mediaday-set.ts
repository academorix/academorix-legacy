/*
 * Media day sets (ACA-867, slice 1 of the server shape the CTO approved on 2 Dec 2026): the pure half
 * of the academy look, team sets, reference photos and the family asks. Shared by
 * `services/showcase/mediaday` and its tests; no I/O, no Encore. Flag `mediaday` stays OFF.
 *
 * What lives here:
 *   - the closed words of the six set-up tables (written-out unions, checked with `satisfies`);
 *   - the consent check at job time (`portraitJobConsentAt`): no portrait job may start without a
 *     photo consent in force for THAT athlete, and the AI portrait yes, read when the job starts;
 *   - what a consent withdrawal deletes (`mediadayWithdrawalPlan`) and how long a reference photo
 *     is kept after a set ends (`referencePhotoDeleteAt`, `referencePhotosDue`);
 *   - the audit changes of both, ids and counts only (`withdrawalAuditChanges`,
 *     `retentionAuditChanges`): never a file id, a name or a photo.
 * Readiness is computed on every read (`mediadayReadiness`), never stored, so a withdrawal applies at once.
 */
import type { PortraitStatus } from "./mediaday";
import { consentInForce, type ConsentState, type UnattributedInput } from "../safety/consent";

// --- closed words (Encore's parser refuses `(typeof LIST)[number]`: unions are written out) ----

/** The studio background of the academy look. */
export type MediadayStudioLook = "glow" | "grey" | "white" | "dusk";
export const MEDIADAY_STUDIO_LOOKS = [
  "glow",
  "grey",
  "white",
  "dusk",
] as const satisfies readonly MediadayStudioLook[];

/** The pose of the academy look. `ball_under_arm` becomes `arms_crossed` for a sport without a ball. */
export type MediadayPose = "arms_crossed" | "hands_behind" | "ball_under_arm";
export const MEDIADAY_POSES = [
  "arms_crossed",
  "hands_behind",
  "ball_under_arm",
] as const satisfies readonly MediadayPose[];

/** The check of one kit photo (shirt, crest, tracksuit). Kit photos show objects, never a person. */
export type MediadayKitCheck = "pending" | "sharp" | "too_blurry" | "has_person";
export const MEDIADAY_KIT_CHECKS = [
  "pending",
  "sharp",
  "too_blurry",
  "has_person",
] as const satisfies readonly MediadayKitCheck[];

/** A version of the academy look. A refused version never replaces the one in use. */
export type MediadayLookStatus = "checking" | "in_use" | "refused" | "superseded";
export const MEDIADAY_LOOK_STATUSES = [
  "checking",
  "in_use",
  "refused",
  "superseded",
] as const satisfies readonly MediadayLookStatus[];

/** One team set: one run of portraits for one team. */
export type MediadaySetStatus =
  | "preparing"
  | "making"
  | "in_review"
  | "with_families"
  | "finished"
  | "stopped";
export const MEDIADAY_SET_STATUSES = [
  "preparing",
  "making",
  "in_review",
  "with_families",
  "finished",
  "stopped",
] as const satisfies readonly MediadaySetStatus[];

/** Why a member of a set got no portrait job. */
export type MediadayLeftOutReason =
  | "coach_left_out"
  | "no_reference_photo"
  | "consent_missing"
  | "too_young"
  | "failed_checks";
export const MEDIADAY_LEFT_OUT_REASONS = [
  "coach_left_out",
  "no_reference_photo",
  "consent_missing",
  "too_young",
  "failed_checks",
] as const satisfies readonly MediadayLeftOutReason[];

/** Who added the athlete's reference photo: the family, or a coach at training. */
export type MediadayReferenceSource = "family" | "venue";
export const MEDIADAY_REFERENCE_SOURCES = [
  "family",
  "venue",
] as const satisfies readonly MediadayReferenceSource[];

/** Where Media day photos are processed. The only region is the UAE (owner, 14 Nov). */
export type MediadayProcessingRegion = "uae";
export const MEDIADAY_PROCESSING_REGIONS = [
  "uae",
] as const satisfies readonly MediadayProcessingRegion[];

/** The photo answer of the Consent Centre, as a set reads it. */
export type MediadayPhotoAnswer = "yes" | "no" | "none";

/** The AI portrait answer (its own consent kind, MD-2). Only `yes` lets a job start. */
export type MediadayAiPortraitAnswer = "yes" | "no" | "not_asked" | "asked" | "no_answer";
export const MEDIADAY_AI_PORTRAIT_ANSWERS = [
  "yes",
  "no",
  "not_asked",
  "asked",
  "no_answer",
] as const satisfies readonly MediadayAiPortraitAnswer[];

/** A member's readiness, computed on every read. */
export type MediadayReadiness =
  | "ready"
  | "waiting_for_family"
  | "no_reference_photo"
  | "photo_consent_refused"
  | "too_young"
  | "left_out";
export const MEDIADAY_READINESS = [
  "ready",
  "waiting_for_family",
  "no_reference_photo",
  "photo_consent_refused",
  "too_young",
  "left_out",
] as const satisfies readonly MediadayReadiness[];

// --- numbers ----------------------------------------------------------------------------------

/** The youngest minimum age an academy may set for portraits. */
export const MEDIADAY_LOOK_MIN_AGE_FLOOR = 6;
/** The highest minimum age (18: everyone older decides for themselves). */
export const MEDIADAY_LOOK_MIN_AGE_CEILING = 18;
/** The coach's free "Try again" per member: one more. */
export const MEDIADAY_SET_MAX_TRIES = 1;
/** A reference photo is deleted this many days after the last set it was in ended (ruling 8). */
export const MEDIADAY_REFERENCE_RETENTION_DAYS = 30;

const DAY_MS = 86_400_000;

// --- set states -------------------------------------------------------------------------------

const SET_NEXT: Readonly<Record<MediadaySetStatus, readonly MediadaySetStatus[]>> = {
  preparing: ["making", "stopped"],
  // Stop: `in_review` when anything was made, else `stopped`.
  making: ["in_review", "stopped"],
  in_review: ["with_families", "stopped"],
  with_families: ["finished"],
  finished: [],
  stopped: [],
};

export const canMoveSet = (from: MediadaySetStatus, to: MediadaySetStatus): boolean =>
  SET_NEXT[from].includes(to);

/** A live set blocks a second one for the same team (`team_sets_live_uq`). */
export const isLiveSet = (s: MediadaySetStatus): boolean =>
  s === "preparing" || s === "making" || s === "in_review" || s === "with_families";

/** A set that ended: its reference photos start their retention clock. */
export const isEndedSet = (s: MediadaySetStatus): boolean => s === "finished" || s === "stopped";

/** The pose a set freezes at start: a sport without a ball can't hold one. */
export function effectivePose(pose: MediadayPose, sportHasBall: boolean): MediadayPose {
  return pose === "ball_under_arm" && !sportHasBall ? "arms_crossed" : pose;
}

/** A minimum age the look may carry: a whole number from the floor to the ceiling. */
export function isLookMinAge(n: number): boolean {
  return (
    Number.isInteger(n) && n >= MEDIADAY_LOOK_MIN_AGE_FLOOR && n <= MEDIADAY_LOOK_MIN_AGE_CEILING
  );
}

// --- readiness (computed, never stored) -------------------------------------------------------

export interface MediadayReadinessInput {
  included: boolean;
  photos: MediadayPhotoAnswer;
  aiPortrait: MediadayAiPortraitAnswer;
  /** The athlete's age today; null when unknown (counts as too young: fail closed). */
  age: number | null;
  /** The minimum age the set's pinned look carries. */
  minAge: number;
  hasReferencePhoto: boolean;
}

/** One no wins; the order is the board's: left out, photo no, too young, waiting, no photo, ready. */
export function mediadayReadiness(m: MediadayReadinessInput): MediadayReadiness {
  if (!m.included) return "left_out";
  if (m.photos !== "yes") return m.photos === "no" ? "photo_consent_refused" : "waiting_for_family";
  if (m.age === null || m.age < m.minAge) return "too_young";
  if (m.aiPortrait !== "yes") return "waiting_for_family";
  if (!m.hasReferencePhoto) return "no_reference_photo";
  return "ready";
}

// --- the consent check at job time ------------------------------------------------------------

/** The photo consent as the Consent Centre answered it for one athlete, read at job time. */
export interface MediadayPhotoConsentRead {
  /** Whose consent this is: it must be the job's athlete. */
  athleteId: string;
  state: Pick<ConsentState, "granted" | "textVersion" | "askAgain" | "graceUntil"> &
    UnattributedInput;
}

export interface PortraitJobConsentInput {
  /** The athlete the job is for. */
  athleteId: string;
  /** The photo consent read now; null when it could not be read (fails closed). */
  photo: MediadayPhotoConsentRead | null;
  /** The AI portrait answer read now; null when it could not be read (fails closed). */
  aiPortrait: MediadayAiPortraitAnswer | null;
}

export type PortraitJobConsentRefusal =
  | "consent_unreadable"
  | "consent_other_athlete"
  | "photo_consent_missing"
  | "ai_portrait_consent_missing";
export const PORTRAIT_JOB_CONSENT_REFUSALS = [
  "consent_unreadable",
  "consent_other_athlete",
  "photo_consent_missing",
  "ai_portrait_consent_missing",
] as const satisfies readonly PortraitJobConsentRefusal[];

export type PortraitJobConsentCheck =
  | { ok: true }
  | { ok: false; reason: PortraitJobConsentRefusal };

/**
 * May a portrait job for this athlete start NOW? Called when a set enqueues a job and again by the
 * worker right before the provider call (a withdrawal can land while a job waits). Needs a photo
 * consent in force at `now` for this very athlete (`consentInForce`: a yes to the current wording,
 * or the academy's grace for an unversioned one) AND the AI portrait yes. Anything unread fails
 * closed. A refusal is a closed word; it never carries the consent's details.
 */
export function portraitJobConsentAt(
  input: PortraitJobConsentInput,
  now: Date,
): PortraitJobConsentCheck {
  if (input.photo === null || input.aiPortrait === null)
    return { ok: false, reason: "consent_unreadable" };
  if (!input.athleteId || input.photo.athleteId !== input.athleteId)
    return { ok: false, reason: "consent_other_athlete" };
  if (!consentInForce("photo", input.photo.state, now))
    return { ok: false, reason: "photo_consent_missing" };
  if (input.aiPortrait !== "yes") return { ok: false, reason: "ai_portrait_consent_missing" };
  return { ok: true };
}

// --- deletion on a consent withdrawal ---------------------------------------------------------

/** Which consent was withdrawn. Either one deletes the same things (one no wins). */
export type MediadayWithdrawnConsent = "photo" | "ai_portrait";

/** What Media day holds about one athlete, as ids (the service reads it under the tenant). */
export interface MediadayAthleteHoldings {
  athleteId: string;
  jobs: readonly {
    id: string;
    status: PortraitStatus;
    provider: string;
    providerRef: string | null;
    referenceFileId: string;
    /** The athlete's own kit photos (a single request). A set job's kit is the academy look's. */
    kitFileIds: readonly string[];
    resultFileId: string | null;
    setId: string | null;
  }[];
  referencePhotos: readonly { id: string; fileId: string }[];
  members: readonly { id: string; setStatus: MediadaySetStatus; included: boolean }[];
}

export interface MediadayWithdrawalPlan {
  /** Live jobs, cancelled FIRST so no worker starts one while the rest is deleted. */
  cancelJobIds: string[];
  /** The provider's copies to remove (kept on the job only for this). */
  providerCopies: { provider: string; ref: string }[];
  /** Files to delete by id: reference photos, the athlete's own kit photos, the portraits. */
  deleteFileIds: string[];
  /** `reference_photos` rows to delete. */
  deleteReferencePhotoIds: string[];
  /** Members of live sets: set `included = false`, `left_out_reason = 'consent_missing'`. */
  leaveOutMemberIds: string[];
  /** Every job of the athlete, deleted last (their events go with them). */
  deleteJobIds: string[];
}

const uniq = (xs: readonly string[]): string[] => [...new Set(xs.filter((x) => x.length > 0))];

/**
 * Everything a withdrawal of the photo or AI portrait consent removes for one athlete (MD-7): the
 * portraits and the provider's copies, the reference photos, the athlete's own kit photos, and the
 * jobs; members of a live set are left out with `consent_missing`. A set job's kit photos are the
 * academy look's (an object, never a person) and stay. The family ask stays: it is the record that
 * the family was asked once, which is why they are never asked again. Pure: the service runs the
 * steps in the order of the fields (cancel, provider, files, rows), each safe to repeat.
 */
export function mediadayWithdrawalPlan(h: MediadayAthleteHoldings): MediadayWithdrawalPlan {
  const live = (s: PortraitStatus) => s === "queued" || s === "running";
  const files: string[] = [];
  for (const j of h.jobs) {
    files.push(j.referenceFileId);
    if (j.setId === null) files.push(...j.kitFileIds);
    if (j.resultFileId) files.push(j.resultFileId);
  }
  for (const r of h.referencePhotos) files.push(r.fileId);
  const copies = new Map<string, { provider: string; ref: string }>();
  for (const j of h.jobs)
    if (j.providerRef)
      copies.set(`${j.provider}\u0000${j.providerRef}`, {
        provider: j.provider,
        ref: j.providerRef,
      });
  return {
    cancelJobIds: uniq(h.jobs.filter((j) => live(j.status)).map((j) => j.id)),
    providerCopies: [...copies.values()],
    deleteFileIds: uniq(files),
    deleteReferencePhotoIds: uniq(h.referencePhotos.map((r) => r.id)),
    leaveOutMemberIds: uniq(
      h.members.filter((m) => m.included && isLiveSet(m.setStatus)).map((m) => m.id),
    ),
    deleteJobIds: uniq(h.jobs.map((j) => j.id)),
  };
}

// --- reference photo retention -----------------------------------------------------------------

export interface ReferencePhotoRetentionInput {
  /** The sets the athlete is a member of, with when each ended (null while live). */
  sets: readonly { status: MediadaySetStatus; finishedAt: string | null }[];
}

/**
 * When a reference photo is due for deletion: MEDIADAY_REFERENCE_RETENTION_DAYS after the last set
 * the athlete was in ended. Null while any of their sets is live, and while they were never in an
 * ended set (the family's own DELETE and a withdrawal still delete it at once).
 */
export function referencePhotoDeleteAt(input: ReferencePhotoRetentionInput): string | null {
  if (input.sets.some((s) => isLiveSet(s.status))) return null;
  let last = Number.NEGATIVE_INFINITY;
  for (const s of input.sets) {
    if (!isEndedSet(s.status) || s.finishedAt === null) continue;
    const t = Date.parse(s.finishedAt);
    if (Number.isFinite(t) && t > last) last = t;
  }
  if (last === Number.NEGATIVE_INFINITY) return null;
  return new Date(last + MEDIADAY_REFERENCE_RETENTION_DAYS * DAY_MS).toISOString();
}

/** The reference photos due at `now` (ids only), for the daily sweep. */
export function referencePhotosDue(
  photos: readonly ({ id: string } & ReferencePhotoRetentionInput)[],
  now: Date,
): string[] {
  const out: string[] = [];
  for (const p of photos) {
    const at = referencePhotoDeleteAt(p);
    if (at !== null && Date.parse(at) <= now.getTime()) out.push(p.id);
  }
  return out;
}

// --- audit: ids and counts only ------------------------------------------------------------------

/** One audit change of a Media day set-up step: a count, never a file id, a name or a photo. */
export interface MediadayAuditCount {
  field: string;
  after: number;
  class: "internal";
}

const n = (field: string, after: number): MediadayAuditCount => ({
  field,
  after,
  class: "internal",
});

/** The audit action of a withdrawal (`@academorix/audit`): its target is the athlete's portraits. */
export const MEDIADAY_WITHDRAWAL_AUDIT_ACTION = "portrait.withdrawn";
/** The audit action of the retention sweep. */
export const MEDIADAY_RETENTION_AUDIT_ACTION = "portrait.references_expired";

/** The changes `portrait.withdrawn` records: counts only. */
export function withdrawalAuditChanges(plan: MediadayWithdrawalPlan): MediadayAuditCount[] {
  return [
    n("jobsCancelled", plan.cancelJobIds.length),
    n("providerCopiesRemoved", plan.providerCopies.length),
    n("filesDeleted", plan.deleteFileIds.length),
    n("referencePhotosDeleted", plan.deleteReferencePhotoIds.length),
    n("membersLeftOut", plan.leaveOutMemberIds.length),
    n("jobsDeleted", plan.deleteJobIds.length),
  ];
}

/** The changes `portrait.references_expired` records: one count. */
export function retentionAuditChanges(dueIds: readonly string[]): MediadayAuditCount[] {
  return [n("referencePhotosDeleted", dueIds.length)];
}
