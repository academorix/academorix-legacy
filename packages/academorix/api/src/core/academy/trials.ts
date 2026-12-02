import type { Gender, Id, Iso, IsoDate, RegistrationId, SportKey } from "@academorix/domain";

import type { TrialBookingView } from "./enrollment";
import type { Idempotent } from "../idempotency";

/*
 * Trials (Teams › Trials) — trial sessions per team and the candidates invited to them:
 * invite → attend (or no-show) → outcome (offer / waitlist / decline) → convert.
 *
 * Converting never creates an athlete directly: it files a registration request through the
 * existing enrollment flow (`submitPublicRegistration`-shaped, preferred team = the trial's
 * team), and the registrations queue accepts it — which creates the athlete, guardians, first
 * membership and first invoice there.
 *
 * Who (decision recorded in `@academorix/iam` console-areas): owners, admins, branch managers
 * and front desk run the board (`leads.manage`). A coach opens it for his own teams only: he
 * sees his teams' sessions and candidates *without guardian contact details*, marks
 * attendance and records the outcome (his verdict); inviting and converting stay with the
 * workspace.
 */

export type TrialSlotId = `tsl_${string}`;
export type TrialCandidateId = `tcd_${string}`;

export type TrialCandidateStatus = "invited" | "attended" | "no_show" | "cancelled";
export type TrialDecision = "offer" | "waitlist" | "decline";

export interface TrialSlotView {
  id: TrialSlotId;
  teamId: Id<"team">;
  teamName: string;
  sportKey: SportKey;
  branchName: string;
  venue: string;
  startsAt: Iso;
  endsAt: Iso;
  capacity: number;
  invited: number;
  attended: number;
  /** In the past (attendance can be recorded). */
  past: boolean;
}

export interface TrialCandidateView {
  id: TrialCandidateId;
  slotId: TrialSlotId;
  teamId: Id<"team">;
  teamName: string;
  startsAt: Iso;
  child: { firstName: string; lastName: string; dateOfBirth: IsoDate; gender: Gender; age: number };
  /** Null for a coach — contact details stay with the front desk. */
  guardian: { name: string; email: string; phone: string | null } | null;
  source: string | null;
  status: TrialCandidateStatus;
  decision: TrialDecision | null;
  note: string | null;
  /** Set once converted: the registration request in Enrollment › Registrations. */
  registrationId: RegistrationId | null;
  invitedAt: Iso;
  can: { attend: boolean; decide: boolean; convert: boolean };
  /**
   * Trial-day video (video.trialDay): the video consent recorded on the trial registration (null:
   * never asked, which counts as no). `valid`: granted by the right person for the trialist's age
   * today (the guardian for a child, the trialist from 18), against the current text.
   */
  videoConsent?: TrialVideoConsent | null;
  /** The server's answer: may the caller record the video consent (front desk / reviewer). */
  canRecordVideoConsent?: boolean;
}

export interface TrialVideoConsent {
  granted: boolean;
  /**
   * guardian | trialist: their own decision. paper_form (ACA-2584, CTO ruling FIG-88): a signed
   * paper form staff put on file, shown as "Paper form on file" until the family confirms it (it
   * becomes their own) or withdraws it in the family app. Staff never record it as theirs.
   */
  givenBy: "guardian" | "trialist" | "paper_form";
  recordedAt: Iso;
  valid: boolean;
  /**
   * R2 (ACA-2584): a paper form received after the guardian's own no: "received, waiting for the
   * guardian to confirm". Video stays off until the guardian confirms it in the family app.
   */
  pending?: boolean;
  /** The paper form behind a `paper_form` consent (never its contents); null otherwise. */
  paperForm?: TrialVideoPaperFormView | null;
}

/** A trial video paper form as every reader sees it: a scan attached, its form version, legacy. */
export interface TrialVideoPaperFormView {
  hasFile: boolean;
  formTemplateId: Id<"documentTemplate"> | null;
  formVersion: number | null;
  attestedAt: Iso;
  /** Recorded by staff before the ruling, migrated with no form: waiting for the family. */
  legacy: boolean;
}

/** One trialist on the caller's own trial request, with the video consent as it stands. */
export interface MyTrialVideoConsent {
  candidateId: TrialCandidateId;
  childFirstName: string;
  /** null = never asked; `givenBy: paper_form` = a paper form on file the guardian may confirm. */
  consent: TrialVideoConsent | null;
  /**
   * R6 (ACA-2584): the server's answer whether the guardian may answer it: while the trialist is a
   * child; from 18 the trialist decides and the guardian only reads it (the server refuses both).
   */
  canDecide: boolean;
}

/** Staff put the family's signed paper form on file (a yes), with the attestation. */
export interface TrialVideoPaperFormInput {
  /** The caller's own `consent_paper_form` upload. */
  fileId: Id<"file">;
  /** A documents template of kind `consent`, and the version signed. */
  formTemplateId: Id<"documentTemplate">;
  formVersion: number;
}

/** Board column a candidate sits in. */
export type TrialStage = "invited" | "attended" | "offer" | "waitlist" | "decline";

export const trialStage = (c: Pick<TrialCandidateView, "status" | "decision">): TrialStage =>
  c.decision ??
  (c.status === "attended" ? "attended" : c.status === "no_show" ? "decline" : "invited");

export interface TrialBoard {
  slots: readonly TrialSlotView[];
  candidates: readonly TrialCandidateView[];
  /**
   * Enrollment's lead-linked bookings on trial sessions in reach (the same rows Leads › trial
   * shows), so Leads and Trials never disagree. Read-only here; they are run from the lead.
   */
  leadBookings: readonly TrialBookingView[];
  /** Teams the caller may run trials for (a coach: his own). */
  teams: readonly { id: Id<"team">; name: string; sportKey: SportKey; branchName: string }[];
  can: { invite: boolean; schedule: boolean };
}

export interface TrialsApi {
  /** `GET /trials` — upcoming and recent trial sessions with their candidates. */
  trialBoard(): Promise<TrialBoard>;
  /** A trial session for a team (workspace only). */
  createTrialSlot(
    input: Idempotent & {
      teamId: Id<"team">;
      startsAt: Iso;
      durationMinutes: number;
      venue?: string | null;
      capacity: number;
    },
  ): Promise<TrialSlotView>;
  /** Invites a child to a session; the guardian gets the invitation (workspace only). */
  inviteTrialCandidate(
    input: Idempotent & {
      slotId: TrialSlotId;
      child: { firstName: string; lastName: string; dateOfBirth: IsoDate; gender: Gender };
      guardian: { firstName: string; lastName: string; email: string; phone: string | null };
      source?: string | null;
    },
  ): Promise<TrialCandidateView>;
  /** Attended / no-show, once the session has started (coach of the team or workspace). */
  recordTrialAttendance(
    input: Idempotent & { candidateId: TrialCandidateId; attended: boolean },
  ): Promise<TrialCandidateView>;
  /** Offer / waitlist / decline, after attendance (coach of the team or workspace). */
  decideTrialCandidate(
    input: Idempotent & {
      candidateId: TrialCandidateId;
      decision: TrialDecision;
      note?: string | null;
    },
  ): Promise<TrialCandidateView>;
  /**
   * An offered candidate → a registration request in the existing enrollment flow (workspace
   * only; once — a second call returns the same registration).
   */
  convertTrialCandidate(
    input: Idempotent & { candidateId: TrialCandidateId },
  ): Promise<TrialCandidateView>;
  /**
   * Trial-day video (video.trialDay; not_found while off). ACA-2584 (CTO ruling, FIG-88): staff
   * never record the family's consent as theirs. A yes is only the family's SIGNED PAPER FORM on
   * file: the scan, the academy's consent form version and the staff attestation (without them:
   * `people_trial_video_paper_form_required`); it reads "Paper form on file". A refusal or
   * withdrawal the family made is always accepted and deletes the trialist's clips and stats.
   * `givenBy` names whose form or refusal it is (the guardian for a child, the trialist from 18).
   */
  recordTrialVideoConsent(
    input: Idempotent & {
      candidateId: TrialCandidateId;
      granted: boolean;
      givenBy: "guardian" | "trialist";
      /** A yes: the signed paper form. */
      paperForm?: TrialVideoPaperFormInput | null;
      /** A yes: the staff attestation was ticked, against `PAPER_FORM_ATTESTATION_VERSION`. */
      attest?: boolean;
      attestationVersion?: string;
    },
  ): Promise<TrialCandidateView>;
  /**
   * ACA-2584, the family app: the trialists on the caller's own trial requests, each with the
   * video consent as it stands, and the consent text version a yes is given against.
   */
  myTrialVideoConsents(): Promise<{
    items: readonly MyTrialVideoConsent[];
    textVersion: string;
  }>;
  /**
   * The guardian who made the trial request answers themself: a yes confirms a paper form on file
   * (it becomes their own decision, against `textVersion`) or gives it fresh; a no refuses or
   * withdraws it at once. Anyone else answers not_found.
   */
  setMyTrialVideoConsent(
    input: Idempotent & {
      candidateId: TrialCandidateId;
      granted: boolean;
      /** The consent text version on screen; a yes needs the current one. */
      textVersion?: string;
    },
  ): Promise<TrialVideoConsent>;
  /** A 5-minute link to the trial video paper form's scan (that guardian, or trial staff). */
  trialVideoPaperFormFileUrl(
    candidateId: TrialCandidateId,
  ): Promise<{ url: string; expiresAt: string }>;
}

export const TRIAL_STAGE_LABEL: Readonly<Record<TrialStage, string>> = {
  invited: "Invited",
  attended: "Attended",
  offer: "Offer",
  waitlist: "Waitlist",
  decline: "Declined",
};
