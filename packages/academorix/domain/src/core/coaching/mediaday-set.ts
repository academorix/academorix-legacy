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
 *     is kept (`referencePhotoDue`, `referencePhotosDue`: CTO 2 Dec, 30 days after upload unless a
 *     scheduled or live set holds it, 30 days after its last set ended, at once when the athlete
 *     left the academy; a scheduled set holds photos only while its start date is at most 60 days
 *     away, or for 60 days after it was created when it has no date: `setHoldsReferencePhotos`);
 *   - the look's status from its kit checks, the ball per sport, the set counts (slice 2);
 *   - the audit changes of both, ids and counts only (`withdrawalAuditChanges`,
 *     `retentionAuditChanges`): never a file id, a name or a photo.
 * Readiness is computed on every read (`mediadayReadiness`), never stored, so a withdrawal applies at once;
 * the screens show it with an icon and a word (`MEDIADAY_READINESS_DISPLAY`, the feedback family), so a
 * photo "no" reads as Declined and never as waiting.
 */
import type { PortraitStatus } from "./mediaday";
import type { SportKey } from "../sports/sports";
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
/**
 * A reference photo is deleted this many days after it was added, or after the last set it was in
 * ended if that is later; never while a set it is attached to is scheduled or under way (CTO 2 Dec).
 */
export const MEDIADAY_REFERENCE_RETENTION_DAYS = 30;
/**
 * A scheduled (`preparing`) set holds its members' reference photos only while its start date is at
 * most this many days away; with no date (or a date that passed without the set starting), only
 * for this many days after the set was created. Then its photos fall under the 30-day rule
 * (CTO 2 Dec 2026).
 */
export const MEDIADAY_PREPARING_HOLD_DAYS = 60;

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

// --- how a readiness word is shown (the feedback family: icon + word, never colour alone) --------

/** The feedback family status a readiness word shows with. */
export type MediadayReadinessTone = "success" | "warning" | "danger" | "neutral";

/** The icon a readiness word shows with (Gravity UI names; each app maps them to its icon set). */
export type MediadayReadinessIcon =
  | "circle-check"
  | "clock"
  | "camera"
  | "circle-xmark"
  | "person"
  | "circle-minus";

/** One readiness word's display: status, icon and the catalogue key of its word (en + ar first). */
export interface MediadayReadinessDisplay {
  tone: MediadayReadinessTone;
  icon: MediadayReadinessIcon;
  /** `@academorix/i18n` key, `mediaday.readiness.<word>`. */
  labelKey: string;
}

/**
 * Every readiness word with its icon and word. A photo "no" (`photo_consent_refused`) reads
 * Declined with a crossed circle, never as waiting: the family answered, nobody is asked again.
 */
export const MEDIADAY_READINESS_DISPLAY: Readonly<
  Record<MediadayReadiness, MediadayReadinessDisplay>
> = {
  ready: { tone: "success", icon: "circle-check", labelKey: "mediaday.readiness.ready" },
  waiting_for_family: {
    tone: "warning",
    icon: "clock",
    labelKey: "mediaday.readiness.waiting_for_family",
  },
  no_reference_photo: {
    tone: "warning",
    icon: "camera",
    labelKey: "mediaday.readiness.no_reference_photo",
  },
  photo_consent_refused: {
    tone: "danger",
    icon: "circle-xmark",
    labelKey: "mediaday.readiness.photo_consent_refused",
  },
  too_young: { tone: "neutral", icon: "person", labelKey: "mediaday.readiness.too_young" },
  left_out: { tone: "neutral", icon: "circle-minus", labelKey: "mediaday.readiness.left_out" },
};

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

// --- reference photo retention (CTO 2 Dec) -----------------------------------------------------

/** Why the retention sweep deletes a reference photo (a closed word; counts only in audit). */
export type ReferencePhotoDueReason = "unattached" | "set_ended" | "athlete_left";
export const REFERENCE_PHOTO_DUE_REASONS = [
  "unattached",
  "set_ended",
  "athlete_left",
] as const satisfies readonly ReferencePhotoDueReason[];

/** One set an athlete is a member of, as the retention rule reads it. */
export interface ReferencePhotoRetentionSet {
  status: MediadaySetStatus;
  /** When it ended (finished or stopped); null while live. */
  finishedAt: string | null;
  /** When it was created (ISO instant): the clock of a scheduled set with no start date. */
  createdAt: string;
  /** The day it is planned to run (`YYYY-MM-DD`), or null when none was given. */
  startsOn: string | null;
}

export interface ReferencePhotoRetentionInput {
  /** When the photo was added (ISO instant). */
  addedAt: string;
  /** The sets the athlete is a member of. */
  sets: readonly ReferencePhotoRetentionSet[];
  /**
   * The athlete's membership with the academy ended (people answers archived, or no record).
   * False when it could not be read: the time rule still applies, nothing is deleted on a guess.
   */
  membershipEnded: boolean;
}

/** A due date and why, or null while the photo is kept. */
export interface ReferencePhotoDue {
  at: string;
  reason: ReferencePhotoDueReason;
}

const plusDays = (t: number) => t + MEDIADAY_REFERENCE_RETENTION_DAYS * DAY_MS;

/** The start of the UTC day of `t`. */
const utcDay = (t: number) => t - (((t % DAY_MS) + DAY_MS) % DAY_MS);

/**
 * Does this set hold its members' reference photos at `now` (CTO 2 Dec 2026)?
 *   - under way (`making`, `in_review`, `with_families`): yes;
 *   - scheduled (`preparing`) with a start date today or later: only while that date is at most
 *     MEDIADAY_PREPARING_HOLD_DAYS away (a set planned further out holds nothing yet);
 *   - scheduled with no start date, or one that passed without the set starting: only for
 *     MEDIADAY_PREPARING_HOLD_DAYS after the set was created (an unreadable creation time holds
 *     nothing: the cap is the point, and the photo still has its own 30 days);
 *   - ended: no (its own path, 30 days after it ended).
 */
export function setHoldsReferencePhotos(set: ReferencePhotoRetentionSet, now: Date): boolean {
  if (set.status !== "preparing") return isLiveSet(set.status);
  const t = now.getTime();
  const hold = MEDIADAY_PREPARING_HOLD_DAYS * DAY_MS;
  const starts = set.startsOn === null ? Number.NaN : Date.parse(`${set.startsOn}T00:00:00Z`);
  if (Number.isFinite(starts) && starts >= utcDay(t)) return starts - t <= hold;
  const created = Date.parse(set.createdAt);
  return Number.isFinite(created) && t < created + hold;
}

/**
 * When a reference photo is due for deletion at `now` (CTO 2 Dec 2026):
 *   - the athlete's membership with the academy ended: at once (`athlete_left`);
 *   - attached to a set that holds it now (`setHoldsReferencePhotos`: under way, or scheduled with
 *     a start date at most 60 days away, or scheduled without a date for 60 days after it was
 *     created): kept, however old, so a photo added for next month's set survives until that set
 *     runs and ends;
 *   - otherwise MEDIADAY_REFERENCE_RETENTION_DAYS after it was added, or that many days after the
 *     last set it was in ended, whichever is later (`unattached`, or `set_ended` when the set's
 *     clock is the later one).
 * A consent withdrawal, the family's own delete and the athlete's purge still delete it at once
 * (other paths). An unreadable `addedAt` is kept (null) rather than deleted on a guess.
 */
export function referencePhotoDue(
  input: ReferencePhotoRetentionInput,
  now: Date,
): ReferencePhotoDue | null {
  const added = Date.parse(input.addedAt);
  if (!Number.isFinite(added)) return null;
  if (input.membershipEnded) return { at: new Date(added).toISOString(), reason: "athlete_left" };
  if (input.sets.some((s) => setHoldsReferencePhotos(s, now))) return null;
  let lastEnded = Number.NEGATIVE_INFINITY;
  for (const s of input.sets) {
    if (!isEndedSet(s.status) || s.finishedAt === null) continue;
    const t = Date.parse(s.finishedAt);
    if (Number.isFinite(t) && t > lastEnded) lastEnded = t;
  }
  const byUpload = plusDays(added);
  if (lastEnded !== Number.NEGATIVE_INFINITY && plusDays(lastEnded) > byUpload)
    return { at: new Date(plusDays(lastEnded)).toISOString(), reason: "set_ended" };
  return { at: new Date(byUpload).toISOString(), reason: "unattached" };
}

/** The due date alone, as read at `now` (null while kept). */
export function referencePhotoDeleteAt(
  input: ReferencePhotoRetentionInput,
  now: Date,
): string | null {
  return referencePhotoDue(input, now)?.at ?? null;
}

/** The reference photos due at `now` (ids and the reason), for the daily sweep. */
export function referencePhotosDue(
  photos: readonly ({ id: string } & ReferencePhotoRetentionInput)[],
  now: Date,
): { id: string; reason: ReferencePhotoDueReason }[] {
  const out: { id: string; reason: ReferencePhotoDueReason }[] = [];
  for (const p of photos) {
    const due = referencePhotoDue(p, now);
    if (due !== null && Date.parse(due.at) <= now.getTime())
      out.push({ id: p.id, reason: due.reason });
  }
  return out;
}

// --- the academy look -------------------------------------------------------------------------

/**
 * Whether a sport's portrait can hold a ball under the arm (`effectivePose`). Sport data, keyed by
 * every sport (a new sport fails to compile until it is answered), never a branch on a key.
 */
export const MEDIADAY_SPORT_HOLDS_BALL: Readonly<Record<SportKey, boolean>> = {
  football: true,
  swimming: false,
  tennis: false,
  basketball: true,
  karate: false,
  volleyball: true,
  handball: true,
  padel: false,
  athletics: false,
  gymnastics: false,
  generic: false,
};

/** The ball answer for a team's sport key; an unknown key holds none (the pose falls back). */
export function sportHoldsBall(sportKey: string): boolean {
  return (MEDIADAY_SPORT_HOLDS_BALL as Readonly<Record<string, boolean>>)[sportKey] === true;
}

/** The kit photos of one look version and their check words (null without the photo). */
export interface MediadayLookChecks {
  shirt: MediadayKitCheck | null;
  crest: MediadayKitCheck | null;
  tracksuit: MediadayKitCheck | null;
}

/**
 * The status a new look version takes from its checks: `in_use` once the crest and a shirt or a
 * tracksuit are sharp; `checking` while any photo waits; `refused` otherwise (a refused version
 * never replaces the saved one).
 */
export function mediadayLookStatus(c: MediadayLookChecks): MediadayLookStatus {
  const all = [c.shirt, c.crest, c.tracksuit];
  if (all.includes("pending")) return "checking";
  if (c.crest === "sharp" && (c.shirt === "sharp" || c.tracksuit === "sharp")) return "in_use";
  return "refused";
}

/** The written text version of the processing terms: letters, digits, dots and dashes, 1 to 64. */
export function isProcessingTextVersion(v: string): boolean {
  return /^[a-z0-9][a-z0-9.-]{0,63}$/.test(v);
}

/** A wording still in draft (ends `-draft`) is never accepted, as with the consent text. */
export const isDraftTextVersion = (v: string): boolean => v.endsWith("-draft");

// --- set counts -----------------------------------------------------------------------------------

/** The four counts a set shows, from its members' readiness. */
export interface MediadaySetCounts {
  ready: number;
  waiting: number;
  noPhoto: number;
  notIncluded: number;
}

export function mediadaySetCounts(rs: readonly MediadayReadiness[]): MediadaySetCounts {
  const c: MediadaySetCounts = { ready: 0, waiting: 0, noPhoto: 0, notIncluded: 0 };
  for (const r of rs) {
    if (r === "ready") c.ready += 1;
    else if (r === "no_reference_photo") c.noPhoto += 1;
    else if (r === "left_out") c.notIncluded += 1;
    else c.waiting += 1;
  }
  return c;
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
/**
 * The audit action (and ops alert, routed to the alerts channel) when a reference photo's storage
 * object still could not be deleted after five tries in one sweep: the photo id and counts only.
 */
export const MEDIADAY_REMOVAL_FAILED_AUDIT_ACTION = "media_day_reference_photo.removal_failed";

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

/** The changes `portrait.references_expired` records: the total and one count per reason. */
export function retentionAuditChanges(
  due: readonly { reason: ReferencePhotoDueReason }[],
): MediadayAuditCount[] {
  const by = (r: ReferencePhotoDueReason) => due.filter((d) => d.reason === r).length;
  return [
    n("referencePhotosDeleted", due.length),
    n("unattached", by("unattached")),
    n("afterSetEnded", by("set_ended")),
    n("athleteLeft", by("athlete_left")),
  ];
}
