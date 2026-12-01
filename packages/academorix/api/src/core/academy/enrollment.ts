/**
 * M4 Enrollment & CRM — the client surface and read models: the leads pipeline (kanban),
 * trial bookings, registration requests (family app, public link, front desk) and their
 * review, per-team waitlists with auto-offers, and place offers with an acceptance deadline
 * whose acceptance places the child and issues the first invoice (the payment link).
 *
 * Every read model carries the server's `can` / blockers so screens never recompute rules.
 */
import type {
  ContactPurpose,
  FollowUpState,
  Id,
  Iso,
  IsoDate,
  Lead,
  LeadActivity,
  LeadActivityKind,
  LeadDraft,
  LeadId,
  LeadStage,
  LostReason,
  Money,
  Offer,
  OfferCountdown,
  OfferId,
  OfferStatus,
  Registration,
  RegistrationDecision,
  RegistrationFormAnswers,
  RegistrationId,
  RegistrationRequestDraft,
  SourceStat,
  SportKey,
  TrialBooking,
  TrialBookingId,
  TrialOutcome,
  WaitlistEntry,
  WaitlistEntryId,
  WaitlistPriority,
} from "@academorix/domain";

import type { FormDocument } from "../platform/forms";
import type { Idempotent } from "../idempotency";

// --- trials -----------------------------------------------------------------------------------

/** A trial session (Teams → Trials owns them; enrollment books people onto them). */
export interface TrialSessionView {
  id: Id<"event">;
  title: string;
  sportKey: SportKey;
  teamId: Id<"team"> | null;
  teamName: string | null;
  branchName: string;
  venue: string;
  startsAt: Iso;
  endsAt: Iso;
  booked: number;
  capacity: number;
  /** Why nobody else can be booked on it, or null. */
  blocker: string | null;
}

export interface TrialBookingView extends TrialBooking {
  session: Pick<TrialSessionView, "id" | "title" | "startsAt" | "venue" | "teamName">;
}

// --- leads ------------------------------------------------------------------------------------

export interface LeadView extends Lead {
  ownerName: string | null;
  referredByName: string | null;
  followUp: FollowUpState;
  trial: TrialBookingView | null;
  lastActivityAt: Iso | null;
  /** Stages this lead may be dropped on (the server's rules, with a lost reason assumed). */
  moves: readonly LeadStage[];
  /** Why a marketing email can't go to this lead, or null. */
  marketingBlocker: string | null;
  can: { edit: boolean; message: boolean };
}

export interface LeadActivityView extends LeadActivity {
  byName: string | null;
}

export interface LeadBoard {
  leads: readonly LeadView[];
  sources: readonly SourceStat[];
  followUpsDue: number;
  can: { create: boolean; edit: boolean; message: boolean };
}

export interface LeadDetail {
  lead: LeadView;
  activities: readonly LeadActivityView[];
  registration: RegistrationView | null;
}

export interface LeadQuery {
  q?: string;
  source?: Lead["source"];
  ownerUserId?: Id<"user">;
  /** Only leads whose follow-up is due or overdue. */
  followUp?: "due";
}

export interface MessageLeadsResult {
  sent: readonly LeadId[];
  skipped: readonly { leadId: LeadId; name: string; reason: string }[];
}

// --- registrations ------------------------------------------------------------------------------

/** One team a registration could go to, with the numbers the reviewer decides on. */
export interface PlacementOption {
  teamId: Id<"team">;
  teamName: string;
  sportKey: SportKey;
  ageGroup: string;
  branchName: string;
  capacity: number;
  enrolled: number;
  openOffers: number;
  waiting: number;
  free: number;
  window: { id: Id<"window">; name: string; remaining: number | null } | null;
  /** Age fit on the season's cut-off; `ageNote` explains a miss. */
  eligible: boolean;
  ageNote: string | null;
  plan: { id: Id<"plan">; name: string; price: Money } | null;
}

export interface RegistrationView extends Registration {
  age: number;
  preferredTeamName: string | null;
  resultTeamName: string | null;
  /** The waitlist position while waitlisted. */
  waitlistPosition: number | null;
  can: { review: boolean; withdraw: boolean };
  /** The academy's own questions answered (row 12.37); read with that version's labels. */
  form: RegistrationFormAnswers | null;
}

export interface RegistrationDetail {
  registration: RegistrationView;
  /** Teams of the requested programme, best fit first. */
  placements: readonly PlacementOption[];
  lead: Pick<LeadView, "id" | "stage" | "source"> | null;
  /** An existing athlete matching the child (name + date of birth). */
  duplicateOf: { id: Id<"athlete">; name: string } | null;
}

export interface RegistrationQuery {
  status?: Registration["status"] | "open";
  channel?: Registration["channel"];
  sportKey?: SportKey;
}

/** What the family app / public form can ask for. */
export interface RegistrationOptions {
  academyName: string;
  programmes: readonly {
    sportKey: SportKey;
    label: string;
    window: { id: Id<"window">; name: string; closesAt: Iso } | null;
    teams: readonly {
      id: Id<"team">;
      name: string;
      ageGroup: string;
      branchName: string;
      full: boolean;
    }[];
  }[];
  /** The academy's own registration questions (row 12.37); null = none. Send answers as `form`. */
  form: { key: string; version: number; document: FormDocument } | null;
}

// --- waitlist + offers ----------------------------------------------------------------------------

export interface OfferView extends Offer {
  /** Effective status (a sent offer past its deadline reads `expired`). */
  state: OfferStatus;
  countdown: OfferCountdown | null;
  teamName: string;
  sportKey: SportKey;
  guardianName: string;
  childName: string;
  /** The first invoice once accepted — pay it to confirm the place. */
  payLink: {
    invoiceId: Id<"invoice">;
    number: string;
    amountDue: Money;
    status: string;
    /** In-app path to pay (`/pay/<invoiceId>` on mobile, the invoice in the console). */
    path: string;
  } | null;
  plan: { id: Id<"plan">; name: string; price: Money } | null;
  can: { withdraw: boolean; extend: boolean; respond: boolean; respondOnBehalf: boolean };
}

export interface WaitlistEntryView extends WaitlistEntry {
  position: number | null;
  guardianName: string;
  age: number;
  offer: OfferView | null;
}

export interface WaitlistTeamView {
  team: { id: Id<"team">; name: string; sportKey: SportKey; ageGroup: string; branchName: string };
  capacity: number;
  enrolled: number;
  openOffers: number;
  free: number;
  window: { id: Id<"window">; name: string; remaining: number | null } | null;
  waiting: number;
  entries: readonly WaitlistEntryView[];
}

export interface WaitlistBoard {
  teams: readonly WaitlistTeamView[];
  can: { manage: boolean };
}

export interface OfferQuery {
  state?: OfferStatus;
  teamId?: Id<"team">;
}

export interface WaitlistRunResult {
  offered: readonly OfferView[];
  expired: readonly OfferView[];
}

// --- the family's view -------------------------------------------------------------------------

export interface FamilyEnrollment {
  registrations: readonly RegistrationView[];
  waitlist: readonly {
    entryId: WaitlistEntryId;
    childName: string;
    teamName: string;
    sportKey: SportKey;
    status: WaitlistEntry["status"];
    priority: WaitlistPriority;
    /** 1 = next in line. */
    position: number | null;
    waitingCount: number;
    joinedAt: Iso;
  }[];
  offers: readonly OfferView[];
}

// --- the client ----------------------------------------------------------------------------------

export interface EnrollmentApi {
  // leads (console)
  adminLeads(q?: LeadQuery): Promise<LeadBoard>;
  adminLead(id: LeadId): Promise<LeadDetail>;
  createLead(input: Idempotent & LeadDraft): Promise<LeadView>;
  updateLead(
    input: Idempotent & {
      leadId: LeadId;
      patch: Partial<{
        ownerUserId: Id<"user"> | null;
        followUpOn: IsoDate | null;
        sourceDetail: string | null;
        sportKey: SportKey | null;
        contact: Lead["contact"];
        /**
         * Only `false` (ACA-2584): staff record a stop request the person made in person or by
         * phone. A marketing opt-in is never given by staff; the person gives it themselves.
         */
        marketingConsent: false;
      }>;
    },
  ): Promise<LeadView>;
  moveLead(
    input: Idempotent & { leadId: LeadId; to: LeadStage; lostReason?: LostReason; note?: string },
  ): Promise<LeadView>;
  logLeadActivity(
    input: Idempotent & {
      leadId: LeadId;
      kind: Extract<LeadActivityKind, "note" | "call" | "email" | "whatsapp" | "meeting">;
      body: string;
      followUpOn?: IsoDate | null;
    },
  ): Promise<LeadDetail>;
  /** Consent-aware: marketing goes only to leads with recorded consent; the rest are skipped. */
  messageLeads(
    input: Idempotent & {
      leadIds: readonly LeadId[];
      purpose: ContactPurpose;
      channel: "email" | "whatsapp";
      body: string;
    },
  ): Promise<MessageLeadsResult>;

  // trials
  trialSessions(): Promise<readonly TrialSessionView[]>;
  bookTrial(input: Idempotent & { leadId: LeadId; sessionId: Id<"event"> }): Promise<LeadView>;
  recordTrial(
    input: Idempotent & {
      bookingId: TrialBookingId;
      attended: boolean;
      outcome?: TrialOutcome | null;
      note?: string | null;
    },
  ): Promise<LeadView>;

  // registrations
  registrationOptions(): Promise<RegistrationOptions>;
  /** The family app: the signed-in guardian asks for a place. */
  submitRegistration(input: Idempotent & RegistrationRequestDraft): Promise<RegistrationView>;
  /**
   * The academy's public link — no sign-in; the guardian's account is made on acceptance.
   * `tenantId` is the academy the link names (`/register/<tenant>`): there is no session to
   * carry it. An unknown academy answers `not_found`.
   */
  submitPublicRegistration(
    input: Idempotent & RegistrationRequestDraft & { tenantId: Id<"tenant"> },
  ): Promise<{ id: RegistrationId }>;
  adminRegistrations(q?: RegistrationQuery): Promise<readonly RegistrationView[]>;
  adminRegistration(id: RegistrationId): Promise<RegistrationDetail>;
  /**
   * Review → accept into a team (creates the athlete via `createAthlete`: eligibility,
   * guardians, first membership and first invoice), waitlist on a full team, or decline.
   */
  decideRegistration(
    input: Idempotent & {
      registrationId: RegistrationId;
      decision: RegistrationDecision;
      teamId?: Id<"team">;
      planId?: Id<"plan">;
      /** Accept only: a promo code for the first invoice (a discount targeting registrations). */
      promoCode?: string;
      reason?: string;
      ageOverride?: boolean;
    },
  ): Promise<RegistrationView>;

  // waitlist + offers
  adminWaitlist(q?: { teamId?: Id<"team"> }): Promise<WaitlistBoard>;
  joinWaitlist(
    input: Idempotent & {
      teamId: Id<"team">;
      athleteId?: Id<"athlete">;
      child?: { firstName: string; lastName: string; dateOfBirth: IsoDate };
      guardianUserId: Id<"user">;
      priority?: WaitlistPriority;
      note?: string;
    },
  ): Promise<WaitlistEntryView>;
  removeFromWaitlist(
    input: Idempotent & { entryId: WaitlistEntryId; reason: string },
  ): Promise<WaitlistEntryView>;
  /** Offer the place to this entry now (out of turn needs a reason). */
  sendOffer(
    input: Idempotent & {
      entryId: WaitlistEntryId;
      expiresAt?: Iso;
      planId?: Id<"plan">;
      reason?: string;
    },
  ): Promise<OfferView>;
  /** The sweep the backend runs on a schedule and on every freed place: expire, then auto-offer. */
  runWaitlist(input: Idempotent & { teamId?: Id<"team"> }): Promise<WaitlistRunResult>;
  adminOffers(q?: OfferQuery): Promise<readonly OfferView[]>;
  withdrawOffer(input: Idempotent & { offerId: OfferId; reason: string }): Promise<OfferView>;
  extendOffer(input: Idempotent & { offerId: OfferId; expiresAt: Iso }): Promise<OfferView>;
  /**
   * The family answers (or staff record the answer on their behalf). Accepting places the
   * child and issues the first invoice — `payLink` — then frees nothing; declining frees
   * the place and the next family is offered it.
   */
  respondOffer(
    input: Idempotent & { offerId: OfferId; accept: boolean; reason?: string },
  ): Promise<OfferView>;

  // family
  familyEnrollment(): Promise<FamilyEnrollment>;
}
