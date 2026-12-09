/**
 * Trial-day assessment from video (AI scope wave 2, `video.trialDay`; DPIA video §15). An academy
 * films a trial session; the trialists (children invited to a trial, not yet members) get clips
 * and video stats next to the coach's outcome on the trial board. Only staff who review
 * registrations (`registrations.review` at the trial's team) see them.
 *
 * Pure rules shared by the people service (consent on the trial candidate, the outcome), the
 * video-analysis service (`trial-day*.ts`) and the apps:
 *
 * - whose footage may be used: a trialist whose guardian recorded a video consent on the trial
 *   (an adult trialist their own), for the current consent text (`trialVideoConsentValid`);
 *   everyone else is blurred and gets no clips or stats (fail closed);
 * - who stays visible in a trialist's clip: that trialist only (`trialKeepTracks`);
 * - when a trial is over and how long its clips and stats are kept: closed without joining →
 *   the academy's retention setting (default 30 days) after it closed; still undecided →
 *   treated as closed 90 days after the session; joined → a year after the session
 *   (`trialVideoOutcome`, `trialVideoPurgeAt`).
 */
import { VIDEO_FAMILY_CONFIDENCE, VIDEO_METRICS } from "./result-schema";

/**
 * The academy's retention for a closed trial's clips and stats (video-analysis
 * `video_trial_settings`, edited behind the flag): default and bounds.
 */
export const TRIAL_VIDEO_RETENTION_DEFAULT_DAYS = 30;
export const TRIAL_VIDEO_RETENTION_MIN_DAYS = 1;
export const TRIAL_VIDEO_RETENTION_MAX_DAYS = 90;
/** A trial nobody decided counts as closed this long after its session. */
export const TRIAL_VIDEO_UNDECIDED_CLOSE_DAYS = 90;
/** A trialist who joined: their trial clips and stats are kept this long after the session. */
export const TRIAL_VIDEO_JOINED_KEEP_DAYS = 365;
/**
 * The consent wording version; a consent recorded against another text is not valid.
 * trial-video-v2 (ACA-2125): "Video is hosted on Google Cloud in Doha, Qatar" replaced "Video stays
 * in the UAE"; a v1 consent must be asked again.
 * trial-video-v3 (3 Dec 2026 (ACA-3137, the owner-signed interim EU hosting package, part 4; signed by the owner, 3 Dec 2026, FIG-88), row 3): "Video is hosted on Amazon
 * Web Services in Helsinki, Finland, for now" replaced "Video is hosted on Google Cloud in Doha,
 * Qatar"; a v2 consent must be asked again.
 */
export const TRIAL_VIDEO_CONSENT_TEXT_VERSION = "trial-video-v4"; // Hetzner pack C3 (ACA-4070)

const DAY = 86_400_000;

export const TRIAL_VIDEO_CONSENT_GIVERS = ["guardian", "trialist"] as const;
export type TrialVideoConsentGiver = (typeof TRIAL_VIDEO_CONSENT_GIVERS)[number];

/**
 * ACA-2584 (CTO ruling, FIG-88): staff never record a trial video consent as if the guardian (or
 * the adult trialist) gave it. Staff may only put a signed paper form on file (`paper_form`): a
 * scan in a private file slot, the academy's form version and the staff attestation. The guardian
 * (or the adult trialist) confirms it in the family app, which makes it their own decision.
 */
export type TrialVideoConsentBasis = TrialVideoConsentGiver | "paper_form";

/** The paper form behind a `paper_form` trial video consent (never the form's contents). */
export interface TrialVideoPaperForm {
  /** The scan (`consent_paper_form` file); null only for a migrated legacy record. */
  fileId: string | null;
  /** The academy's consent form (a documents template of kind `consent`) and its version. */
  formTemplateId: string | null;
  formVersion: number | null;
  attestedByUserId: string;
  attestedAt: string;
  attestationVersion: string;
  /**
   * A consent staff recorded before the ruling, migrated with no form attached (it was recorded
   * as the guardian's or the trialist's): asked again until the family confirms it.
   */
  legacy?: boolean;
  /**
   * R8 (ACA-2584, D1): whose signed form it is. From 18 the desk puts on file only the trialist's
   * own signed form (`trialist`), which is their own decision; under 18 it is the guardian's. Read
   * by the giver rule for the trialist's age today (`trialVideoConsentGiverError`): a guardian's
   * form (or one with no signer recorded) is asked again from 18, never valid, never deleted.
   */
  signedBy?: TrialVideoConsentGiver;
}

/** What the trial record keeps about the video consent (who gave it, who recorded it, when). */
export interface TrialVideoConsent {
  granted: boolean;
  givenBy: TrialVideoConsentBasis;
  recordedByUserId: string;
  recordedAt: string;
  textVersion: string;
  /** Present when `givenBy` is `paper_form`. */
  paperForm?: TrialVideoPaperForm | null;
  /**
   * R1/R2 (ACA-2584, CTO rules): the guardian said no (or withdrew) themself in the family app, and
   * that no still stands. Kept across every later staff write (a desk refusal, a paper form), so a
   * paper form received after it is only "received, waiting for the guardian to confirm"
   * (`trialVideoPaperPending`) and never a yes. Cleared only by the guardian's own yes.
   */
  guardianRefusal?: { userId: string; at: string } | null;
}

/**
 * Who may give the consent for a trialist of this age: the guardian for a child, the trialist
 * themself from 18. Returns the error to show, or null when the giver fits. FAILS CLOSED (R6,
 * ACA-2584; twin of main hotfix #4, 2a494e4a73): an age that can't be read (NaN, from a missing or
 * unreadable birth date) fits neither giver, so no consent is recorded or counted until the birth
 * date is fixed (a paper form on file is asked again: blurred, kept, never deleted for it).
 */
export function trialVideoConsentGiverError(givenBy: string, age: number): string | null {
  if (!(TRIAL_VIDEO_CONSENT_GIVERS as readonly string[]).includes(givenBy))
    return "Say who gave the consent: the guardian or the trialist";
  if (!Number.isFinite(age))
    return "The trialist's date of birth can't be read. Correct it, then record the consent";
  if (age < 18 && givenBy !== "guardian")
    return "A trialist under 18 needs their guardian's consent";
  if (age >= 18 && givenBy !== "trialist") return "An adult trialist gives their own consent";
  return null;
}

/**
 * Where a trialist's video consent stands (ACA-2125). Two different "no"s:
 *
 * - `valid`: a yes, from the right person for their age today, against the current consent text;
 * - `ask_again`: a yes given against an older consent text, or by someone who no longer fits the
 *   trialist's age. Ask again: blur the trialist and don't link them, but KEEP what was made.
 *   Never a reason to delete; only the retention date deletes it if nobody answers;
 * - `refused`: an explicit no, or a withdrawal (a later no). The one consent state that deletes;
 * - `missing`: never asked. Counts as no; nothing was made, so nothing to delete.
 */
export type TrialVideoConsentState = "valid" | "ask_again" | "refused" | "missing";

export function trialVideoConsentState(
  c: TrialVideoConsent | null | undefined,
  age: number,
): TrialVideoConsentState {
  if (!c) return "missing";
  // R1: the guardian's own no wins over paper or the desk, whatever their dates.
  if (c.granted !== true || c.guardianRefusal) return "refused";
  // A paper form on file counts (its form version stands in for the consent text) when its signer
  // fits the trialist's age today (R8: from 18 only the trialist's own form); a migrated legacy
  // record with no form, or a guardian's form from 18, is asked again: blur, keep, never delete.
  if (c.givenBy === "paper_form")
    return paperFormOnFile(c.paperForm) &&
      trialVideoConsentGiverError(c.paperForm?.signedBy ?? "guardian", age) === null
      ? "valid"
      : "ask_again";
  if (c.textVersion !== TRIAL_VIDEO_CONSENT_TEXT_VERSION) return "ask_again";
  return trialVideoConsentGiverError(c.givenBy, age) === null ? "valid" : "ask_again";
}

/**
 * R2 (ACA-2584): a paper form staff put on file after the guardian's own no: stored as "received,
 * waiting for the guardian to confirm". Video stays off (the state is `refused`) until the guardian
 * confirms it in the family app, which makes it their own yes.
 */
export function trialVideoPaperPending(c: TrialVideoConsent | null | undefined): boolean {
  return !!c && c.granted === true && c.givenBy === "paper_form" && !!c.guardianRefusal;
}

/** A paper form with its scan and the academy's form version, not a migrated legacy record. */
export function paperFormOnFile(p: TrialVideoPaperForm | null | undefined): boolean {
  return (
    !!p && p.legacy !== true && !!p.fileId && !!p.formTemplateId && Number.isInteger(p.formVersion)
  );
}

/**
 * The footage of this trialist may be used: a granted consent, from the right person for their
 * age today, recorded against the current consent text. Anything else is no (fail closed): blur,
 * don't link. Whether to DELETE is a separate question (`trialVideoConsentPurges`).
 */
export function trialVideoConsentValid(
  c: TrialVideoConsent | null | undefined,
  age: number,
): boolean {
  return trialVideoConsentState(c, age) === "valid";
}

/**
 * Whether this consent state deletes the trialist's clips and stats now: only an explicit refusal
 * or a withdrawal. A consent text change (`ask_again`) never deletes anything (ACA-2125).
 */
export function trialVideoConsentPurges(state: TrialVideoConsentState | null | undefined): boolean {
  return state === "refused";
}

/** The academy's retention in days, clamped to its bounds (the default for anything else). */
export function trialVideoRetentionDays(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number.NaN;
  if (!Number.isInteger(n)) return TRIAL_VIDEO_RETENTION_DEFAULT_DAYS;
  return Math.min(TRIAL_VIDEO_RETENTION_MAX_DAYS, Math.max(TRIAL_VIDEO_RETENTION_MIN_DAYS, n));
}

export type TrialVideoOutcome = "open" | "joined" | "closed";

/**
 * Where a trialist's trial stands. Joined: their registration request was accepted. Closed
 * without joining: a no-show, cancelled, declined, or the registration request declined or
 * withdrawn. Anything else (invited, attended, offered, waitlisted, a request still open) is open.
 */
export function trialVideoOutcome(c: {
  status: string;
  decision: string | null;
  registrationStatus: string | null;
}): TrialVideoOutcome {
  if (c.registrationStatus === "accepted") return "joined";
  if (c.registrationStatus === "declined" || c.registrationStatus === "withdrawn") return "closed";
  if (c.status === "no_show" || c.status === "cancelled") return "closed";
  if (c.decision === "decline") return "closed";
  return "open";
}

/**
 * When a trialist's clips and stats are deleted. Closed: the retention after it closed. Open: as
 * if it closed 90 days after the session. Joined: a year after the session. Never before the
 * session itself.
 */
export function trialVideoPurgeAt(o: {
  outcome: TrialVideoOutcome;
  closedAt: Date | null;
  sessionAt: Date;
  retentionDays: number;
}): Date {
  const keep = trialVideoRetentionDays(o.retentionDays) * DAY;
  const session = o.sessionAt.getTime();
  if (o.outcome === "joined") return new Date(session + TRIAL_VIDEO_JOINED_KEEP_DAYS * DAY);
  if (o.outcome === "closed") {
    const closed = Math.max(session, o.closedAt?.getTime() ?? session);
    return new Date(closed + keep);
  }
  return new Date(session + TRIAL_VIDEO_UNDECIDED_CLOSE_DAYS * DAY + keep);
}

/**
 * Who stays visible in a trialist's clip: that trialist's track only. Every other trialist (even
 * one with consent), coach and passer-by is blurred: the clip is about one person's assessment.
 */
export function trialKeepTracks(featuredTrackId: string): string[] {
  return [featuredTrackId];
}

export interface TrialStatInput {
  metric: string;
  value: number;
  confidence: number;
}

/**
 * The stats shown next to the coach's outcome: the known metrics at or above the family
 * confidence, in the catalogue's order. Unknown metrics and unsure numbers are left out.
 */
export function trialVideoStats(metrics: readonly TrialStatInput[]): TrialStatInput[] {
  const order = new Map<string, number>(VIDEO_METRICS.map((m, i) => [m, i]));
  return metrics
    .filter((m) => order.has(m.metric) && m.confidence >= VIDEO_FAMILY_CONFIDENCE)
    .sort((a, b) => order.get(a.metric)! - order.get(b.metric)!)
    .map((m) => ({ metric: m.metric, value: m.value, confidence: m.confidence }));
}

/** A trial session's video: waiting for the upload → analysing → ready for review (or failed). */
export const TRIAL_VIDEO_SESSION_STATUSES = [
  "awaiting_upload",
  "analysing",
  "review",
  "failed",
] as const;
export type TrialVideoSessionStatus = (typeof TRIAL_VIDEO_SESSION_STATUSES)[number];

/** One trialist's assessment: clips being cut → ready (or failed). */
export const TRIAL_ASSESSMENT_STATUSES = ["cutting", "ready", "failed"] as const;
export type TrialAssessmentStatus = (typeof TRIAL_ASSESSMENT_STATUSES)[number];
