/**
 * Venue income (V24): the API contract of the hire chain the console manages: the hire terms of each space (how a hire
 * ends, how long, how far ahead), the academy's catalogue of extras, and quotes (hire, sponsorship, group deal, other).
 * Served by `services/venue/facilities` (`hire-terms.ts`, `hire-extras.ts`, `hire-quotes.ts`) behind the flag
 * `facilities.hireIncome`; a call while it is off answers `failed_precondition`.
 *
 * Money is integer minor units in the academy's currency. The server computes every line, total and VAT amount: the
 * client never adds them up. `facilities.view` reads terms and extras; `facilities.manage` changes them and makes,
 * moves and replaces quotes. `canManage` on a row is the server's answer for that row: screens hide what it says no to.
 *
 * Quotes carry the hirer's name, email and phone (personal data): they reach managers only, the reads are `specialCategory`
 * (never persisted on the client) and no hook keeps them after the screen closes.
 *
 * Events and parties packages (ACA-1498, flag `facilities.eventPackages` on top of `facilities.hireIncome`, and the
 * `payments` money module): a packaged event or party (spaces, a set length, extras included, a VAT-included price) is
 * sold as a hire quote (`HireQuoteDraft.packageId`), approved by a second manager when anyone under 18 takes part, and
 * paid through a guest pay link (the space is held, the deposit rides on the link). The screens wait for their board
 * (and apps/venue, ACA-2653); this is the contract they will call.
 */
import type {
  ExtraKind,
  ExtraUnit,
  HireEnding,
  HireRoute,
  Id,
  PackageKind,
  Iso,
  QuoteKind,
  QuoteStatus,
} from "@academorix/domain";

import type { Idempotent } from "../idempotency";

// --- hire terms -------------------------------------------------------------------------------------

/** A space for hire and its terms (a space with no terms is not for hire). */
export interface HireTermsView {
  spaceId: Id<"resource">;
  spaceName: string;
  /** The scheduling resource kind (hall, court, pitch, pool, lane). */
  spaceKind: string;
  ending: HireEnding;
  /** The shortest hire, minutes (quarter hours). */
  minMinutes: number;
  /** The longest hire, minutes (quarter hours); null = the general limit of a day. */
  maxMinutes: number | null;
  /** Bookable from this many hours ahead. */
  leadMinHours: number;
  /** ... to this many days ahead. */
  leadMaxDays: number;
  /** Optimistic lock: send it back on the next change. */
  version: number;
  updatedAt: Iso;
  canManage: boolean;
}

export interface HireTermsDraft {
  spaceId: Id<"resource">;
  /** The version the person edited (0 for a space not for hire yet). */
  version: number;
  ending: HireEnding;
  minMinutes: number;
  /** Omit or null for the general limit of a day. */
  maxMinutes?: number | null;
  leadMinHours: number;
  leadMaxDays: number;
}

// --- extras -----------------------------------------------------------------------------------------

export interface HireExtraView {
  id: Id<"hireExtra">;
  /** The academy's own word for it ("Floodlights"), shown as written. */
  name: string;
  kind: ExtraKind;
  /** Integer minor units per unit. */
  priceMinor: number;
  unit: ExtraUnit;
  /** The spaces it is offered on; empty = every space for hire. */
  spaceIds: readonly Id<"resource">[];
  /** Off = not offered with a hire and listed to managers only. */
  active: boolean;
  version: number;
  updatedAt: Iso;
  canManage: boolean;
}

export interface HireExtraDraft {
  name: string;
  kind: ExtraKind;
  priceMinor: number;
  unit: ExtraUnit;
  /** Empty = every space for hire. */
  spaceIds: readonly Id<"resource">[];
}

// --- events and parties packages (ACA-1498) -------------------------------------------------------------

export interface HirePackageView {
  id: Id<"hirePackage">;
  /** The academy's own word for the offer ("Birthday party"), shown as written. */
  name: string;
  /** `event` | `party` (`PackageKind`). */
  kind: string;
  /** Quarter hours, up to a day. */
  durationMinutes: number;
  /** The whole package, VAT included, integer minor units. */
  priceMinor: number;
  currency: string;
  maxGuests: number;
  /** null = the space's own deposit. */
  depositMinor: number | null;
  /** The spaces it can be held in (one branch). */
  spaceIds: readonly Id<"resource">[];
  /** The extras the price includes. */
  included: readonly { extraId: Id<"hireExtra">; count: number }[];
  /** Off = no new quote is made from it (quotes already made stand); listed to managers only. */
  active: boolean;
  version: number;
  updatedAt: Iso;
  canManage: boolean;
}

export interface HirePackageDraft {
  name: string;
  kind: PackageKind;
  durationMinutes: number;
  priceMinor: number;
  maxGuests: number;
  /** null or left out = the space's own deposit. */
  depositMinor?: number | null;
  spaceIds: readonly Id<"resource">[];
  included?: readonly { extraId: Id<"hireExtra">; count: number }[];
}

/** The sale of a quote made from a package: ids, counts and minor units only. */
export interface HirePackageSaleView {
  packageId: Id<"hirePackage">;
  /** The package version the quote was priced on. */
  packageVersion: number;
  guests: number;
  /** `quoted` | `awaiting_payment` | `paid` | `withdrawn` (`SaleState`). */
  state: string;
  /** Anyone under 18 takes part: a second manager approves before a pay link (the server says who may). */
  needsApproval: boolean;
  approvedBy: Id<"user"> | null;
  approvedAt: Iso | null;
  /** The booking that holds the space while the pay link is out (confirmed once paid). */
  bookingId: Id<"facilityBooking"> | null;
  payLinkCount: number;
  payLinkSentAt: Iso | null;
  paidAt: Iso | null;
  paidMinor: number | null;
  /** Send it back to approve. */
  version: number;
}

/** What a sale move answers: the quote's id, version and status and its sale (the quote itself is reloaded). */
export interface HirePackageSaleResult {
  quoteId: Id<"hireQuote">;
  quoteVersion: number;
  /** The quote's status (`QuoteStatus`). */
  quoteStatus: string;
  packageSale: HirePackageSaleView;
}

/** A pay link, shown ONCE to the manager who sends it to the hirer: never cached, never stored on the client. */
export interface PackagePayLinkView {
  /** `<site>/pay/<token>`. */
  url: string;
  token: string;
  expiresAt: Iso;
  invoiceNumber: string;
  /** What the link charges (the package and the refundable deposit), integer minor units. */
  totalMinor: number;
  currency: string;
  sale: HirePackageSaleResult;
}

// --- quotes -----------------------------------------------------------------------------------------

export interface HireQuoteLineView {
  /** "space.peak", "space.off_peak", "extra:<id>", or "line:<n>" with a name on the line: the screen translates it. */
  key: string;
  /** Hours or a count, shown as written. */
  quantity: number;
  unitMinor: number;
  amountMinor: number;
  /** Sponsorship, group deal and other quotes only: the line's own words. */
  name?: string;
}

export interface HireQuoteTotals {
  subtotalMinor: number;
  netMinor: number;
  vatMinor: number;
  totalMinor: number;
  depositMinor: number;
  payToConfirmMinor: number;
  dueNowMinor: number;
}

export interface HireQuoteView {
  id: Id<"hireQuote">;
  /** "QT-2026-0047". */
  number: string;
  kind: QuoteKind;
  status: QuoteStatus;
  spaceId: Id<"resource"> | null;
  start: Iso | null;
  end: Iso | null;
  lines: readonly HireQuoteLineView[];
  /** `included` (a hire is priced VAT included) | `added` (VAT shown as a line). */
  vatMode: "included" | "added";
  vatRateBps: number;
  depositMinor: number;
  payToConfirmBps: number;
  totals: HireQuoteTotals;
  currency: string;
  validUntil: Iso;
  hirerName: string;
  hirerOrganisation: string | null;
  hirerEmail: string;
  hirerPhone: string | null;
  /**
   * True once the retention job cleared the hirer's contact, 24 months after the hire (ACA-749): show "hirer removed",
   * never `hirerName` or `hirerEmail`.
   */
  hirerRemoved: boolean;
  minorsTakePart: boolean;
  /** Anyone under 18 takes part: the request goes to the academy for approval and nothing is charged. */
  needsApproval: boolean;
  /** The quote that replaced this one, when it was. */
  replacedBy: Id<"hireQuote"> | null;
  /** Set when a quote is made or replaced: where the request goes. */
  route?: HireRoute;
  /** A quote made from an events and parties package: its sale (null for any other quote). */
  packageSale: HirePackageSaleView | null;
  version: number;
  createdAt: Iso;
  updatedAt: Iso;
}

/** A free line of a sponsorship, group deal or other quote (the server computes its amount). */
export interface HireQuoteFreeLine {
  /** 1 to 80 characters, shown on the quote. Never a person's details. */
  name: string;
  /** More than 0, at most two decimals. */
  quantity: number;
  /** Integer minor units per unit. */
  unitMinor: number;
}

/** What a manager enters to make (or replace with) a quote. There is no VAT field: the rate is the academy's own. */
export interface HireQuoteDraft {
  kind: QuoteKind;
  /** A hire: the space (required). Other kinds: the space it concerns, if any. */
  spaceId?: Id<"resource">;
  /** A hire: the window. */
  start?: Iso;
  end?: Iso;
  /** A hire: the extras chosen (active, offered on the space); `count` defaults to 1. */
  extras?: readonly { extraId: Id<"hireExtra">; count?: number }[];
  /** Other kinds: the lines. */
  lines?: readonly HireQuoteFreeLine[];
  /** Other kinds only (0 to 10000, default 5000); a hire is always paid in full. */
  payToConfirmBps?: number;
  /** Open until then (in the future, at most 90 days ahead). */
  validUntil: Iso;
  hirerName: string;
  hirerOrganisation?: string;
  hirerEmail: string;
  hirerPhone?: string;
  /** "Will anyone under 18 take part?" Yes: the request goes to the academy for approval, no deposit is taken. */
  minorsTakePart: boolean;
  /**
   * A hire only: an events and parties package. The server prices the quote from it (its price, the extras it
   * includes, `extras` as add-ons) and its `end` follows from the package's length (leave `end` out).
   */
  packageId?: Id<"hirePackage">;
  /** A package quote: how many guests (1 to the package's most). */
  guests?: number;
}

/** The moves a manager makes; viewed and accepted are the hirer's, replaced is `replaceHireQuote`. */
export type HireQuoteMove = "sent" | "declined" | "expired";

export interface HireQuoteQuery {
  status?: QuoteStatus;
  kind?: QuoteKind;
}

export interface HireApi {
  // terms
  /** The terms of every space for hire the caller may see. */
  hireTerms(): Promise<readonly HireTermsView[]>;
  /** Put a space for hire on these terms, or change them (`facilities.manage` at the space). */
  setHireTerms(input: Idempotent & HireTermsDraft): Promise<HireTermsView>;
  /** Take a space off hire. */
  setHireTermsOff(
    input: Idempotent & { spaceId: Id<"resource">; version: number },
  ): Promise<{ spaceId: Id<"resource">; forHire: false }>;

  // extras
  /** The catalogue; managers also see the extras that are switched off. */
  hireExtras(): Promise<readonly HireExtraView[]>;
  createHireExtra(input: Idempotent & HireExtraDraft): Promise<HireExtraView>;
  updateHireExtra(
    input: Idempotent & HireExtraDraft & { extraId: Id<"hireExtra">; version: number },
  ): Promise<HireExtraView>;
  setHireExtraActive(
    input: Idempotent & { extraId: Id<"hireExtra">; version: number; active: boolean },
  ): Promise<HireExtraView>;

  // quotes
  /** The newest quotes first (at most 100) the caller manages. */
  hireQuotes(query?: HireQuoteQuery): Promise<readonly HireQuoteView[]>;
  /** One quote the caller manages; anything else is `not_found`. */
  hireQuote(quoteId: Id<"hireQuote">): Promise<HireQuoteView>;
  /** Make a DRAFT quote; `route` in the answer says where the request goes. */
  createHireQuote(input: Idempotent & HireQuoteDraft): Promise<HireQuoteView>;
  /** Move a quote along its flow; `version` is the one the person saw (a stale one answers `aborted`). */
  setHireQuoteStatus(
    input: Idempotent & { quoteId: Id<"hireQuote">; version: number; to: HireQuoteMove },
  ): Promise<HireQuoteView>;
  /** Replace a sent or viewed quote with a new draft (a new number); the old one points at it. */
  replaceHireQuote(
    input: Idempotent & HireQuoteDraft & { quoteId: Id<"hireQuote">; version: number },
  ): Promise<HireQuoteView>;

  // events and parties packages
  /** The catalogue; managers also see the packages that are switched off. */
  hirePackages(): Promise<readonly HirePackageView[]>;
  createHirePackage(input: Idempotent & HirePackageDraft): Promise<HirePackageView>;
  /** Change a package; quotes already made keep their price. */
  updateHirePackage(
    input: Idempotent & HirePackageDraft & { packageId: Id<"hirePackage">; version: number },
  ): Promise<HirePackageView>;
  setHirePackageActive(
    input: Idempotent & { packageId: Id<"hirePackage">; version: number; active: boolean },
  ): Promise<HirePackageView>;
  /** A second manager approves a package quote anyone under 18 takes part in (`version`: the sale's). */
  approvePackageQuote(
    input: Idempotent & { quoteId: Id<"hireQuote">; version: number },
  ): Promise<HirePackageSaleResult>;
  /** Hold the space and mint a pay link for a sent package quote: a fresh link each time, the same invoice. */
  sendPackagePayLink(
    input: Idempotent & { quoteId: Id<"hireQuote">; acknowledgeWarnings?: boolean },
  ): Promise<PackagePayLinkView>;
  /** Take the pay link back (the unpaid invoice voided, the space let go); final for the quote. */
  withdrawPackagePayLink(
    input: Idempotent & { quoteId: Id<"hireQuote">; reason: string },
  ): Promise<HirePackageSaleResult>;
}
