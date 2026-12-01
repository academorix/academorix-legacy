/**
 * Ownership transfer (ACA-2774): an owner hands an academy, or an organization, to someone else, so
 * an owner can step down or delete their account without leaving it ownerless. Pure, so every rule
 * is tested on its own (ownership-transfer.test.ts); iam (an academy, `ownership-transfer.ts`) and
 * tenancy (an organization, `org-ownership-transfer.ts`) apply it.
 *
 *   offer    an owner picks an admin who has proved their address and confirms it's them (a strong
 *            step-up). Nothing changes yet. One open offer at a time; it lapses after 7 days.
 *   accept   the person offered it accepts from their own session, with a strong step-up of their
 *            own. Only then does ownership move: they become owner, the person who offered it keeps
 *            admin unless they chose to leave, and the billing contacts move with the owner role.
 *   decline  the person offered it says no.
 *   cancel   the owner who offered it withdraws it.
 *
 * The person must already be an admin: the owner role goes to someone already trusted with
 * everything but billing and ownership, and an admin is a role a guest of an organization that
 * requires single sign-on can never hold (the ACA-2676 guest rule), so a guest never receives
 * ownership. Every refusal is one word the endpoints turn into a stable code; nothing says more
 * about another person than the endpoint's own caller may already see.
 */

/** How long an offer stays open. */
export const OWNERSHIP_OFFER_DAYS = 7;

const DAY_MS = 86_400_000;

/** What an offer hands over. */
export type OwnershipTransferOf = "academy" | "organization";

/** An offer's state. `expired` is never stored by an accept: it is read from the clock. */
export type OwnershipTransferStatus = "pending" | "accepted" | "declined" | "cancelled" | "expired";

export const OWNERSHIP_TRANSFER_STATUSES: readonly OwnershipTransferStatus[] = [
  "pending",
  "accepted",
  "declined",
  "cancelled",
  "expired",
];

export const isOwnershipTransferStatus = (v: unknown): v is OwnershipTransferStatus =>
  OWNERSHIP_TRANSFER_STATUSES.some((s) => s === v);

/** When an offer made at `createdAt` lapses. */
export function ownershipOfferExpiresAt(createdAt: Date): Date {
  return new Date(createdAt.getTime() + OWNERSHIP_OFFER_DAYS * DAY_MS);
}

/**
 * The status as of `now`: a stored `pending` offer at or past its expiry reads `expired`; every
 * other stored status is final and reads as it is. An unknown stored word reads `expired` (closed),
 * never `pending`.
 */
export function ownershipStatusAt(
  row: { status: string; expiresAt: Date },
  now: Date,
): OwnershipTransferStatus {
  if (!isOwnershipTransferStatus(row.status)) return "expired";
  if (row.status === "pending" && now.getTime() >= row.expiresAt.getTime()) return "expired";
  return row.status;
}

/** Why an offer is refused. */
export type OwnershipOfferRefusal =
  /** The caller doesn't own it (or isn't allowed to hand it over). */
  | "not_owner"
  /** Academy only: the caller owns it through its organization; that ownership moves there. */
  | "owned_through_organization"
  /** The caller picked themself. */
  | "self"
  /** The person isn't an active member: answered as not found (no existence leak). */
  | "not_member"
  /** The person hasn't proved their address yet. */
  | "not_verified"
  /** The person already owns it. */
  | "already_owner"
  /** The person isn't an admin (a guest never is). */
  | "not_admin"
  /** Another offer is still open: cancel it first. */
  | "pending";

export interface OwnershipOfferFacts {
  /** The caller holds ownership the offer can hand over (a direct owner grant; an organization owner). */
  callerOwns: boolean;
  /** Academy only: the caller's ownership (also) comes from the academy's organization. */
  callerOwnsThroughOrganization: boolean;
  /** The caller picked themself. */
  self: boolean;
  recipient: {
    /** An active member of the academy, or a member of the organization. */
    member: boolean;
    /** Their address is verified. */
    verified: boolean;
    /** They hold the admin role over the whole academy, or are an organization admin. */
    admin: boolean;
    /** They already own it. */
    owner: boolean;
  };
  /** An offer that hasn't lapsed is still open. */
  pendingOffer: boolean;
}

/** The first reason an offer is refused, or null when it may be made. */
export function ownershipOfferProblem(f: OwnershipOfferFacts): OwnershipOfferRefusal | null {
  if (!f.callerOwns) return "not_owner";
  if (f.callerOwnsThroughOrganization) return "owned_through_organization";
  if (f.self) return "self";
  if (!f.recipient.member) return "not_member";
  if (f.recipient.owner) return "already_owner";
  if (!f.recipient.admin) return "not_admin";
  if (!f.recipient.verified) return "not_verified";
  if (f.pendingOffer) return "pending";
  return null;
}

/** What someone does to an open offer. */
export type OwnershipDecision = "accept" | "decline" | "cancel";

/** Why a decision is refused. */
export type OwnershipDecisionRefusal =
  /** Not an offer the caller may decide (another person's, or none): answered as not found. */
  | "not_found"
  /** Already accepted, declined or cancelled. */
  | "not_pending"
  /** Lapsed. */
  | "expired"
  /** Accept only: the person who offered it no longer owns it. */
  | "offerer_no_longer_owner"
  /** Accept only: the caller is no longer an admin with a verified address (or is no member). */
  | "recipient_no_longer_eligible";

export interface OwnershipDecisionFacts {
  action: OwnershipDecision;
  /** The stored status. */
  status: string;
  expiresAt: Date;
  now: Date;
  callerIsOfferer: boolean;
  callerIsRecipient: boolean;
  /** Accept only, read at the moment of accepting. */
  offererStillOwns: boolean;
  /** Accept only, read at the moment of accepting. */
  recipientStillEligible: boolean;
}

/**
 * The first reason a decision is refused, or null. Accept and decline are the recipient's; cancel is
 * the offerer's. Anyone else is told `not_found`, before anything about the offer's state.
 */
export function ownershipDecisionProblem(
  f: OwnershipDecisionFacts,
): OwnershipDecisionRefusal | null {
  const mine = f.action === "cancel" ? f.callerIsOfferer : f.callerIsRecipient;
  if (!mine) return "not_found";
  const status = ownershipStatusAt({ status: f.status, expiresAt: f.expiresAt }, f.now);
  if (status === "expired") return f.status === "pending" ? "expired" : "not_pending";
  if (status !== "pending") return "not_pending";
  if (f.action !== "accept") return null;
  if (!f.offererStillOwns) return "offerer_no_longer_owner";
  if (!f.recipientStillEligible) return "recipient_no_longer_eligible";
  return null;
}

/** How the caller relates to an open offer, or null when they may not see it. */
export type OwnershipViewer = "offerer" | "recipient" | "owner";

/**
 * Who sees an open offer: the owner who made it, the person offered it, and the other owners (who
 * would otherwise not know ownership is about to move). Nobody else.
 */
export function ownershipViewer(f: {
  callerIsOfferer: boolean;
  callerIsRecipient: boolean;
  callerOwns: boolean;
}): OwnershipViewer | null {
  if (f.callerIsOfferer) return "offerer";
  if (f.callerIsRecipient) return "recipient";
  if (f.callerOwns) return "owner";
  return null;
}

/** What the person who offered it holds once it is accepted. */
export type OwnershipAfterwards = "admin" | "leave";

export const isOwnershipAfterwards = (v: unknown): v is OwnershipAfterwards =>
  v === "admin" || v === "leave";
