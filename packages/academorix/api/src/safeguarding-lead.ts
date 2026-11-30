/**
 * @file safeguarding-lead.ts
 * @description The client contract for naming the safeguarding lead (ACA-2881), over iam's
 * dsl-nominations.ts:
 *
 *   safeguardingLead                   GET  /iam/safeguarding-lead            owners and admins
 *   nominateSafeguardingLead           POST /iam/safeguarding-lead/nominations
 *   cancelSafeguardingLeadNomination   PUT  /iam/safeguarding-lead/nominations/:id/cancel
 *   mySafeguardingLeadOffer            GET  /iam/safeguarding-lead/offer      the person asked
 *   acceptSafeguardingLead             POST /iam/safeguarding-lead/offer/:id/accept
 *   declineSafeguardingLead            POST /iam/safeguarding-lead/offer/:id/decline
 *
 * Purpose: the shapes and methods the console's requirements drawer and the person-asked page use.
 * Boundary: types only; tenant, scope and the member come from the session, never a parameter.
 * Who may ask (`canNominate`) and who may be asked (`candidates`) are the server's answers: a
 * screen shows them, never works them out. Accepting needs a second factor proved in the last few
 * minutes (`step_up_required` otherwise: confirm, then try again).
 * Runtime: any (browser, React Native, node tests).
 * Governing contract: Linear ACA-2881 (CTO ruling 30 Nov).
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
}

/** `GET /iam/safeguarding-lead`. */
export interface SafeguardingLeadState {
  /** The caller may ask someone (an owner or admin in their own session). */
  canNominate: boolean;
  /** The academy's open request, if any (one at a time). */
  open: SafeguardingLeadNomination | null;
  /** Who may be asked now; empty unless `canNominate`. */
  candidates: SafeguardingLeadCandidate[];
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
}
