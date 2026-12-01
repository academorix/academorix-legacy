/*
 * Wire shapes for an ownership transfer (ACA-2774): an academy's (iam ownership-transfer.ts) and an
 * organization's (tenancy org-ownership-transfer.ts) are the same shape. Literal unions are widened
 * to strings for Encore's parser; the values are @academorix/domain ownership-transfer.ts's.
 */

export interface OwnershipPersonWire {
  /** `usr_…` */
  userId: string;
  /** Their display name (the offerer and the person offered it see each other's). */
  name: string;
}

export interface OwnershipTransferWire {
  /** `otr_…` */
  id: string;
  /** academy | organization */
  of: string;
  /** pending | accepted | declined | cancelled | expired (an open offer past its 7 days reads expired). */
  status: string;
  from: OwnershipPersonWire;
  to: OwnershipPersonWire;
  /** admin | leave: what the person who offered it holds once it is accepted. */
  afterwards: string;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
  /** offerer | recipient | owner: how the caller relates to it. */
  viewer: string;
}

export interface OwnershipViewWire {
  /** The open offer the caller may see, or null. */
  transfer: OwnershipTransferWire | null;
  /** Whether the caller may make an offer now (they own it directly and none is open). */
  canOffer: boolean;
}

/** Someone the owner may offer ownership to: an admin with a verified address. */
export interface OwnershipCandidateWire {
  userId: string;
  name: string;
}
