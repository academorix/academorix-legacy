/**
 * @file safeguarding-lead.ts
 * @description The client contract for naming the safeguarding lead (ACA-2881, hardened by
 * ACA-2885), over iam's dsl-nominations.ts and dsl-confirmations.ts:
 *
 *   safeguardingLead                   GET  /iam/safeguarding-lead            owners and admins
 *   nominateSafeguardingLead           POST /iam/safeguarding-lead/nominations
 *   cancelSafeguardingLeadNomination   PUT  /iam/safeguarding-lead/nominations/:id/cancel
 *   mySafeguardingLeadOffer            GET  /iam/safeguarding-lead/offer      the person asked
 *   acceptSafeguardingLead             POST /iam/safeguarding-lead/offer/:id/accept
 *   declineSafeguardingLead            POST /iam/safeguarding-lead/offer/:id/decline
 *   confirmSafeguardingLeadGrant       PUT  /iam/safeguarding-lead/confirmations/:id/confirm
 *
 * Purpose: the shapes and methods the console's requirements drawer and the person-asked page use.
 * Boundary: types only; tenant, scope and the member come from the session, never a parameter.
 * Who may ask (`canNominate`) and who may be asked (`candidates`) are the server's answers: a
 * screen shows them, never works them out. Accepting needs a second factor proved in the last few
 * minutes (`step_up_required` otherwise: confirm, then try again). A support session is refused on
 * every write (`iam_dsl_support_session`). Giving the role to someone who asked or cancelled a
 * request in the last 90 days waits for another academy-wide owner (`iam_dsl_confirm_required`);
 * `canConfirm` on each confirmation is the server's answer of who may confirm it.
 * ACA-2886: a request is for the lead or the deputy (`position`); candidates all hold in-date
 * safeguarding training (`trainingValidTo`) and `excluded` says who else was left out and why;
 * `current` says who holds each position, and asking for a held position ("Change") replaces the
 * holder only when the new person accepts.
 * Runtime: any (browser, React Native, node tests).
 * Governing contract: Linear ACA-2881 (CTO ruling 30 Nov); ACA-2885; ACA-2886.
 */
import type { Idempotent } from "../idempotency";

/** An offer's state. `expired`: it ran out after 7 days with no answer. */
export type SafeguardingLeadOfferStatus =
  | "pending"
  | "accepted"
  | "declined"
  | "cancelled"
  | "expired";

/** The seat a request is for: the safeguarding lead, or the deputy who covers when they are away. */
export type SafeguardingLeadPosition = "lead" | "deputy";

/** Why someone is not offered: no safeguarding training recorded, it ran out, or nobody verified it. */
export type SafeguardingTrainingExclusion =
  | "training_missing"
  | "training_expired"
  | "training_unverified";

/** One request, as owners and admins see it. */
export interface SafeguardingLeadNomination {
  /** `dsn_…` */
  id: string;
  nomineeUserId: string;
  nomineeName: string;
  nominatedByUserId: string;
  nominatedByName: string;
  position: SafeguardingLeadPosition;
  status: SafeguardingLeadOfferStatus;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
}

/** A staff member who may be asked now. */
export interface SafeguardingLeadCandidate {
  userId: string;
  name: string;
  /** They asked or cancelled a request in the last 90 days: another owner confirms if they accept. */
  needsConfirmation: boolean;
  /** The end date (`YYYY-MM-DD`) of their in-date safeguarding training. */
  trainingValidTo: string;
}

/** Someone the training filter left out, and why. */
export interface SafeguardingLeadExcluded {
  userId: string;
  name: string;
  reason: SafeguardingTrainingExclusion;
}

/** Who holds a position now, and since when they accepted. */
export interface SafeguardingLeadHolder {
  userId: string;
  name: string;
  since: string;
}

/** A `dsl` grant waiting for, or holding, another academy-wide owner's confirmation (90-day rule). */
export interface SafeguardingLeadConfirmation {
  /** `dgc_…` */
  id: string;
  subjectUserId: string;
  subjectName: string;
  grantorUserId: string;
  grantorName: string;
  /** grant: given through Users and roles; nomination: an accepted request. */
  via: "grant" | "nomination";
  nominationId: string | null;
  /** requested: waiting for an owner; confirmed: the grant may go ahead, once. */
  status: "requested" | "confirmed" | "used";
  createdAt: string;
  expiresAt: string;
  /** Who confirmed it: an owner's name, or the name Academorix Ops shows academies. */
  confirmedByName: string | null;
  /** When it was confirmed (ISO), else null. */
  confirmedAt: string | null;
  /** Academorix Ops confirmed it (an academy with one owner, ACA-2885 s2). */
  confirmedByOps: boolean;
  /** The caller may confirm it (the server's answer). */
  canConfirm: boolean;
}

/**
 * `GET /support/operator/tenants/:id/safeguarding-lead/confirmations` (Ops, ACA-2885 s2): the
 * academy's open requests. Ops confirms only when `ownerCount` is 1; `canConfirm` is the server's
 * answer for this operator.
 */
export interface OperatorSafeguardingLeadConfirmations {
  ownerCount: number;
  confirmations: SafeguardingLeadConfirmation[];
}

/** Why the safeguarding rota's routing is unhealthy (the delivery monitor's words). */
export type OperatorDslRotaReason = "routing_delayed" | "failed_attempts" | "dead_letter";

/**
 * `GET /support/operator/safeguarding/dsl-rota/health` (Ops, ACA-2960): the delivery health of the
 * safeguarding rota's `grant-changed` subscription. A yes / no, the reasons and three counts; no
 * academy, person, grant, message or case.
 */
export interface OperatorDslRotaHealth {
  healthy: boolean;
  reasons: OperatorDslRotaReason[];
  /** Whole minutes the oldest undelivered grant change has waited; null when none waits. */
  oldestUndeliveredMinutes: number | null;
  retryingMessages: number;
  deadLetters: number;
}

/** `POST /support/operator/safeguarding/dsl-rota/dead-letters/clear` (Ops, ACA-2960): the count cleared. */
export interface OperatorDslRotaCleared {
  cleared: number;
}

/** `GET /iam/safeguarding-lead`. */
export interface SafeguardingLeadState {
  /** The caller may ask someone (an owner or admin in their own session). */
  canNominate: boolean;
  /** The academy's open request for the lead, if any. */
  open: SafeguardingLeadNomination | null;
  /** The academy's open request for the deputy, if any. */
  openDeputy: SafeguardingLeadNomination | null;
  /** Who holds each position now (a lead named outside this flow reads as null). */
  current: { lead: SafeguardingLeadHolder | null; deputy: SafeguardingLeadHolder | null };
  /** How many people hold the role now, however it was given (Name when 0, else Change). */
  holderCount: number;
  /** Who may be asked now (in-date safeguarding training only); empty unless `canNominate`. */
  candidates: SafeguardingLeadCandidate[];
  /** Who was left out by the training filter, and why; empty unless `canNominate`. */
  excluded: SafeguardingLeadExcluded[];
  /** `dsl` grants waiting for, or holding, another owner's confirmation. */
  confirmations: SafeguardingLeadConfirmation[];
}

/** One request, as the person asked sees it. */
export interface SafeguardingLeadOffer {
  id: string;
  nominatedByName: string;
  position: SafeguardingLeadPosition;
  status: SafeguardingLeadOfferStatus;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
}

/** Ask one staff member, for the lead (the default) or the deputy. */
export interface NominateSafeguardingLeadInput extends Idempotent {
  nomineeUserId: string;
  position?: SafeguardingLeadPosition;
}

/** Cancel, accept or decline one request. */
export interface SafeguardingLeadOfferInput extends Idempotent {
  nominationId: string;
}

/** Confirm one waiting `dsl` grant. */
export interface SafeguardingLeadConfirmInput extends Idempotent {
  confirmationId: string;
}

export interface SafeguardingLeadApi {
  /** `GET /iam/safeguarding-lead`: the open request, whether the caller may ask, and who. */
  safeguardingLead(): Promise<SafeguardingLeadState>;
  /** `POST /iam/safeguarding-lead/nominations`: ask another active staff member. */
  nominateSafeguardingLead(
    input: NominateSafeguardingLeadInput,
  ): Promise<SafeguardingLeadNomination>;
  /** `PUT /iam/safeguarding-lead/nominations/:id/cancel`: cancel an open request. */
  cancelSafeguardingLeadNomination(
    input: SafeguardingLeadOfferInput,
  ): Promise<SafeguardingLeadNomination>;
  /** `GET /iam/safeguarding-lead/offer`: the caller's own latest request, if any. */
  mySafeguardingLeadOffer(): Promise<{ offer: SafeguardingLeadOffer | null }>;
  /** `POST /iam/safeguarding-lead/offer/:id/accept`: the person asked accepts (step-up). */
  acceptSafeguardingLead(input: SafeguardingLeadOfferInput): Promise<SafeguardingLeadOffer>;
  /** `POST /iam/safeguarding-lead/offer/:id/decline`: the person asked declines. */
  declineSafeguardingLead(input: SafeguardingLeadOfferInput): Promise<SafeguardingLeadOffer>;
  /** `PUT /iam/safeguarding-lead/confirmations/:id/confirm`: another academy-wide owner confirms. */
  confirmSafeguardingLeadGrant(
    input: SafeguardingLeadConfirmInput,
  ): Promise<SafeguardingLeadConfirmation>;
}
