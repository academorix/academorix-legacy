import type { Gender, Id, Iso, IsoDate, RegistrationId, SportKey } from "@academorix/domain";

import type { TrialBookingView } from "./enrollment";
import type { Idempotent } from "../core/idempotency";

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
  givenBy: "guardian" | "trialist";
  recordedAt: Iso;
  valid: boolean;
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
   * Trial-day video (video.trialDay; not_found while off): the guardian's (or adult trialist's)
   * video consent on the trial registration, granted or refused. A refusal deletes the
   * trialist's clips and stats. A grant names the consent text version the staff showed
   * (`TRIAL_VIDEO_CONSENT_TEXT_VERSION`); any other answers `failed_precondition` (reload and show
   * the current text). A refusal never needs it.
   */
  recordTrialVideoConsent(
    input: Idempotent & {
      candidateId: TrialCandidateId;
      granted: boolean;
      givenBy: "guardian" | "trialist";
      textVersion?: string;
    },
  ): Promise<TrialCandidateView>;
}

export const TRIAL_STAGE_LABEL: Readonly<Record<TrialStage, string>> = {
  invited: "Invited",
  attended: "Attended",
  offer: "Offer",
  waitlist: "Waitlist",
  decline: "Declined",
};
