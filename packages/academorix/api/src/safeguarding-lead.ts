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
 * Runtime: any (browser, React Native, node tests).
 * Governing contract: Linear ACA-2881 (CTO ruling 30 Nov); ACA-2885.
 */
import type { Idempotent } from "./idempotency";

/** An offer's state. `expired`: it ran out after 7 days with no answer. */
export type SafeguardingLeadOfferStatus =
  | "pending"
  | "accepted"
  | "declined"
  | "cancelled"
  | "expired";

/** One request, as owners and admins see it. */
export interface SafeguardingLeadNomination {
  /** `dsn_…` */
  id: string;
  nomineeUserId: string;
  nomineeName: string;
  nominatedByUserId: string;
  nominatedByName: string;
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
  confirmedByName: string | null;
  /** The caller may confirm it (the server's answer). */
  canConfirm: boolean;
}

/** `GET /iam/safeguarding-lead`. */
export interface SafeguardingLeadState {
  /** The caller may ask someone (an owner or admin in their own session). */
  canNominate: boolean;
  /** The academy's open request, if any (one at a time). */
  open: SafeguardingLeadNomination | null;
  /** Who may be asked now; empty unless `canNominate`. */
  candidates: SafeguardingLeadCandidate[];
  /** `dsl` grants waiting for, or holding, another owner's confirmation. */
  confirmations: SafeguardingLeadConfirmation[];
}

/** One request, as the person asked sees it. */
export interface SafeguardingLeadOffer {
  id: string;
  nominatedByName: string;
  status: SafeguardingLeadOfferStatus;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
}

/** Ask one staff member. */
export interface NominateSafeguardingLeadInput extends Idempotent {
  nomineeUserId: string;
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
