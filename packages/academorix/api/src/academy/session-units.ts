import type {
  BookingPolicy,
  EntitlementExceptionKind,
  EntitlementExceptionResolution,
  ExtraDecision,
  ExtraFlag,
  ExtraStatus,
  ExtrasMode,
  IsoDate,
  Money,
  OfferKind,
} from "@academorix/domain";

import type { ChildEntitlements } from "../money/commerce";
import type { Idempotent } from "../core/idempotency";

/*
 * Spec 058 Phase 1c (row 15.18) — the session-units contract the screens use beside the wallet:
 *
 *   family   the pack catalogue + buying a pack, the extra sessions they pay for and answering one
 *            with an authorization (E.25)
 *   console  Settings › Pricing and Booking policies (the versioned price book, E.26), Finance ›
 *            Entitlements per player with the Adjust drawer (E.27), Finance › Exceptions with bulk
 *            decide / resolve (E.28)
 *
 * Tenant and scope are never parameters: they come from the session (AGENTS.md rule 10).
 */

// --- price book (E.26) ------------------------------------------------------------------------------

/** Who / what a PAYG rate or credit rule applies to (null = any). */
export interface PriceSelector {
  kind: string | null;
  scopePath: string | null;
  resourceId: string | null;
  coachId: string | null;
}

export interface PriceEligibility {
  kinds: readonly string[];
  scopePaths: readonly string[];
  minAge: number | null;
  maxAge: number | null;
  resourceIds: readonly string[];
  coachIds: readonly string[];
  weekdays: readonly number[];
}

/** Plan terms (allowance) or pack terms (credits + validity); PAYG has none. */
export interface PriceTerms {
  allowanceMode?: "fixed_cycle" | "weekly_frequency";
  sessionsPerCycle?: number | null;
  sessionsPerWeek?: number | null;
  allowedDays?: readonly number[];
  cycleAnchor?: "calendar_month" | "subscription_start";
  graceDays?: number;
  reserveOnBooking?: boolean;
  carryoverMax?: number;
  credits?: number;
  validityDays?: number;
}

export interface PriceVersion {
  id: string;
  offerKind: OfferKind;
  offerId: string;
  version: number;
  effectiveFrom: IsoDate;
  /** Exclusive end; null = open-ended. */
  effectiveUntil: IsoDate | null;
  priceMinor: number;
  currency: string;
  terms: PriceTerms;
  eligibility: PriceEligibility;
  createdAt: string;
  archivedAt: string | null;
}

/** A plan, pack or PAYG rate with today's price and the scheduled ones. */
export interface PricingOffer {
  kind: OfferKind;
  id: string;
  name: string;
  active: boolean;
  selector: PriceSelector | null;
  current: PriceVersion | null;
  scheduled: readonly PriceVersion[];
}

export interface PaygRate {
  id: string;
  name: string;
  selector: PriceSelector;
  active: boolean;
  createdAt: string;
}

export interface CreditRuleVersion {
  ruleId: string;
  version: number;
  effectiveFrom: IsoDate;
  effectiveUntil: IsoDate | null;
  selector: PriceSelector;
  units: number;
  createdAt: string;
  archivedAt: string | null;
}

export interface BookingPolicyVersion {
  id: string;
  /** The tenant root (academy-wide) or a programme scope path. */
  scopePath: string;
  /** True for the academy-wide version line; a programme version overrides it for that programme. */
  academyWide: boolean;
  version: number;
  effectiveFrom: IsoDate;
  effectiveUntil: IsoDate | null;
  terms: BookingPolicy;
  createdAt: string;
  archivedAt: string | null;
}

// --- family: packs and extras (E.25) ----------------------------------------------------------------

export interface PackOffer {
  id: string;
  name: string;
  description: string;
  priceMinor: number;
  currency: string;
  credits: number;
  validityDays: number;
  eligibility: {
    kinds: readonly string[];
    scopePaths: readonly string[];
    minAge: number | null;
    maxAge: number | null;
    weekdays: readonly number[];
    limitedVenues: boolean;
    limitedCoaches: boolean;
  };
  priceVersionId: string | null;
}

export interface PackCatalogue {
  packs: readonly PackOffer[];
  policy: {
    cancelWindowHours: number;
    lateCancel: "release" | "forfeit";
    noShow: "release" | "forfeit";
  };
}

export interface PackPurchase {
  orderId: string;
  invoiceId: string | null;
  amountMinor: number;
  currency: string;
  /** What the promotion code took off, in minor units (0 without a code; spec 058 E.35). */
  promotionMinor: number;
}

/** An extra session the caller pays for (the authorization sheet reads it). */
export interface FamilyExtra {
  id: string;
  athleteId: string;
  athleteName: string;
  sessionId: string;
  attendedOn: IsoDate;
  status: ExtraStatus;
  /** The pay-as-you-go price (before VAT); null = the academy prices it. */
  amount: Money | null;
  invoiceId: string | null;
  needsAuthorization: boolean;
  createdAt: string;
}

export interface ExtraAuthorizationView {
  id: string;
  athleteId: string;
  payerUserId: string;
  scope: "session" | "standing";
  eventId: string | null;
  maxPerMonth: number | null;
  capMinor: number | null;
  consentVersion: string;
  channel: "app" | "desk" | "web";
  authorizedAt: string;
  revokedAt: string | null;
}

// --- console: entitlements, extras, exceptions (E.27, E.28) ------------------------------------------

export interface EntitlementPlayerRow {
  athleteId: string;
  athleteName: string;
  available: number;
  reserved: number;
  cycleIncluded: number | null;
  cycleUsed: number | null;
  expiringSoon: number;
  openExtras: number;
  openExceptions: number;
  lastActivityAt: string | null;
}

export interface PlayerEntitlements {
  child: ChildEntitlements;
  openExtras: number;
  openExceptions: number;
  extrasThisMonth: number;
}

export interface StaffExtra {
  id: string;
  athleteId: string;
  athleteName: string;
  sessionId: string;
  attendedOn: IsoDate;
  payerUserId: string | null;
  payerName: string | null;
  status: ExtraStatus;
  flag: ExtraFlag | null;
  mode: ExtrasMode;
  authorizationId: string | null;
  amount: Money | null;
  invoiceId: string | null;
  decidedAt: string | null;
  decisionReason: string | null;
  createdAt: string;
}

export interface EntitlementException {
  id: string;
  kind: EntitlementExceptionKind;
  athleteId: string;
  athleteName: string;
  /** null for `pack_reversed` (it is about a lot, not a session). */
  sessionId: string | null;
  bookingId: string | null;
  /** pack_reversed: the lot and the pack's invoice. Optional for adapters that predate them. */
  grantId?: string | null;
  invoiceId?: string | null;
  /** pack_reversed: credits that could not be taken back; payg_held: 1. */
  units?: number | null;
  /** payg_held: the session's locked price (before VAT). */
  amount?: Money | null;
  /** payg_held: `amount` with the VAT the invoice will add (worked out by the server at read time); null when it cannot be. */
  amountWithVat: Money | null;
  keptStatus: "present" | "late" | "absent" | "excused" | null;
  incomingStatus: "present" | "late" | "absent" | "excused" | null;
  occurrences: number;
  status: "open" | "resolved";
  resolution: EntitlementExceptionResolution | null;
  resolvedAt: string | null;
  resolutionReason: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface EntitlementChange {
  athleteId: string;
  kind: "adjust" | "exception";
  units: number;
  grantId: string | null;
  availableAfter: number;
  creditedMinor: number;
}

export interface SessionUnitsApi {
  // family
  /** `GET /commerce/packs` — session packs on sale today, priced from the price book. */
  packCatalogue(): Promise<PackCatalogue>;
  /**
   * Order one pack for one of the caller's children; pay its invoice in the split sheet. A
   * `promoCode` that targets session packs is applied; any other code refuses with the reason.
   */
  buyPack(
    input: Idempotent & { packId: string; athleteId: string; promoCode?: string | null },
  ): Promise<PackPurchase>;
  /** The extra sessions the caller pays for (open ones and the last 90 days). */
  myExtras(): Promise<readonly FamilyExtra[]>;
  /** A payer's own authorizations for a child (staff: every payer's). */
  extraAuthorizations(athleteId: string): Promise<readonly ExtraAuthorizationView[]>;
  /** Agree to pay for extra sessions; `extraId` answers a pending one (it is invoiced at once). */
  giveExtraAuthorization(
    input: Idempotent & {
      athleteId: string;
      scope: "session" | "standing";
      eventId?: string | null;
      maxPerMonth?: number | null;
      capMinor?: number | null;
      consentVersion: string;
      extraId?: string | null;
      payerUserId?: string | null;
    },
  ): Promise<ExtraAuthorizationView>;
  revokeExtraAuthorization(input: Idempotent & { id: string }): Promise<ExtraAuthorizationView>;

  // console: price book (pricing.manage)
  pricingOffers(): Promise<readonly PricingOffer[]>;
  priceVersions(offerId: string): Promise<readonly PriceVersion[]>;
  publishPriceVersion(
    input: Idempotent & {
      offerId: string;
      effectiveFrom: IsoDate;
      effectiveUntil?: IsoDate | null;
      priceMinor: number;
      currency: string;
      terms?: PriceTerms;
      eligibility?: Partial<PriceEligibility>;
    },
  ): Promise<PriceVersion>;
  archivePriceVersion(input: Idempotent & { id: string }): Promise<PriceVersion>;
  createPaygRate(
    input: Idempotent & { name: string; selector?: Partial<PriceSelector> },
  ): Promise<PaygRate>;
  archivePaygRate(input: Idempotent & { id: string }): Promise<PaygRate>;
  creditRules(): Promise<readonly CreditRuleVersion[]>;
  publishCreditRule(
    input: Idempotent & {
      ruleId?: string | null;
      selector?: Partial<PriceSelector>;
      units: number;
      effectiveFrom: IsoDate;
      effectiveUntil?: IsoDate | null;
    },
  ): Promise<CreditRuleVersion>;
  archiveCreditRule(input: Idempotent & { id: string }): Promise<{ archived: number }>;
  bookingPolicyVersions(): Promise<{
    versions: readonly BookingPolicyVersion[];
    settings: BookingPolicy;
  }>;
  publishPolicyVersion(
    input: Idempotent & {
      effectiveFrom: IsoDate;
      terms?: Partial<BookingPolicy>;
      /** A programme scope path inside the caller's grant; omitted = academy-wide. */
      scopePath?: string;
    },
  ): Promise<BookingPolicyVersion>;
  archivePolicyVersion(input: Idempotent & { id: string }): Promise<BookingPolicyVersion>;

  // console: entitlements, extras, exceptions (entitlements.view; writes per permission)
  entitlementPlayers(query?: { athleteId?: string }): Promise<readonly EntitlementPlayerRow[]>;
  playerEntitlements(athleteId: string): Promise<PlayerEntitlements>;
  adjustEntitlement(
    input: Idempotent & { athleteId: string; units: number; reason: string; validDays?: number },
  ): Promise<EntitlementChange>;
  grantEntitlementException(
    input: Idempotent & {
      athleteId: string;
      units: number;
      reason: string;
      validDays?: number;
      creditInvoiceId?: string | null;
      creditMinor?: number | null;
    },
  ): Promise<EntitlementChange>;
  deferredRevenue(): Promise<readonly { currency: string; minor: number }[]>;
  staffExtras(query?: {
    status?: string;
    athleteId?: string;
  }): Promise<{ extras: readonly StaffExtra[]; open: number; canDecide: boolean }>;
  decideExtras(
    input: Idempotent & {
      ids: readonly string[];
      decision: ExtraDecision;
      reason?: string;
      /** One extra only: its price when the programme has no pay-as-you-go rate. */
      amountMinor?: number;
    },
  ): Promise<{ results: readonly { id: string; status: ExtraStatus }[] }>;
  entitlementExceptions(query?: {
    status?: "open" | "resolved" | "all";
    kind?: EntitlementExceptionKind;
    athleteId?: string;
  }): Promise<{
    exceptions: readonly EntitlementException[];
    open: number;
    canResolve: boolean;
  }>;
  resolveEntitlementExceptions(
    input: Idempotent & {
      ids: readonly string[];
      resolution: EntitlementExceptionResolution;
      reason: string;
    },
  ): Promise<{ results: readonly { id: string; resolution: EntitlementExceptionResolution }[] }>;
}
