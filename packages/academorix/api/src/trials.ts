import type {
  Gender,
  Id,
  Iso,
  IsoDate,
  LeadId,
  RegistrationId,
  SportKey,
  TrialBookingId,
} from "@academorix/domain";

/*
 * Trials (Teams › Trials) — trial sessions per team and the candidates invited to them:
 * invite → attend (or no-show) → outcome (offer / waitlist / decline) → convert.
 *
 * One model with Enrollment › Leads: a session here is the `TrialSession` Leads books onto and a
 * candidate is a `TrialBooking` linked to a lead (an invitation finds or creates the lead, and
 * attendance / the offer move it), so both screens show the same bookings.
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

interface Idempotent {
  idempotencyKey: string;
}

/** A trial session (the scheduling event id Leads books onto too). */
export type TrialSlotId = Id<"event">;
/** A trial booking (the same record a lead links to). */
export type TrialCandidateId = TrialBookingId;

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
  /** The trial event was cancelled in scheduling: no new invitations or attendance. */
  cancelled: boolean;
  /** `scheduling` — a trial event synced from the calendar; `board` — scheduled from here. */
  origin: "scheduling" | "board";
}

export interface TrialCandidateView {
  id: TrialCandidateId;
  slotId: TrialSlotId;
  teamId: Id<"team">;
  teamName: string;
  startsAt: Iso;
  /**
   * Date of birth / gender / age are null for a booking made from a lead that doesn't hold them
   * (such a booking can be marked and decided here, converted through the lead).
   */
  child: {
    firstName: string;
    lastName: string;
    dateOfBirth: IsoDate | null;
    gender: Gender | null;
    age: number | null;
  };
  /** Null for a coach — contact details stay with the front desk. */
  guardian: { name: string; email: string | null; phone: string | null } | null;
  source: string | null;
  status: TrialCandidateStatus;
  decision: TrialDecision | null;
  note: string | null;
  /** Set once converted: the registration request in Enrollment › Registrations. */
  registrationId: RegistrationId | null;
  /** The lead behind the booking (Enrollment › Leads shows the same booking). */
  leadId: LeadId | null;
  invitedAt: Iso;
  can: { attend: boolean; decide: boolean; convert: boolean };
}

/** Board column a candidate sits in. */
export type TrialStage = "invited" | "attended" | "offer" | "waitlist" | "decline";

export const trialStage = (c: Pick<TrialCandidateView, "status" | "decision">): TrialStage =>
  c.decision ??
  (c.status === "attended" ? "attended" : c.status === "no_show" ? "decline" : "invited");

export interface TrialBoard {
  slots: readonly TrialSlotView[];
  candidates: readonly TrialCandidateView[];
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
  /**
   * Invites a child to a session (workspace only), linking the booking to the open lead holding
   * the guardian's email — or to a new walk-in lead — which moves to Trial booked. The same
   * child invited again is a rebooking (the earlier booking is cancelled); siblings keep theirs.
   */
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
}

export const TRIAL_STAGE_LABEL: Readonly<Record<TrialStage, string>> = {
  invited: "Invited",
  attended: "Attended",
  offer: "Offer",
  waitlist: "Waitlist",
  decline: "Declined",
};
