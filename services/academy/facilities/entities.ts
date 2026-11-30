import { publicIdPk, publicIdRef, scopedColumns, scopedFilters } from "@academorix/db";
import type {
  FacilityPricing,
  FacilityQuote,
  HireQuoteLine,
  HireSeriesRule,
  PublicBookingRules,
  QuoteTotals,
  WeeklyHours,
} from "@academorix/domain";
import type { VenueModel } from "@academorix/venue";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * facilities' tables. A facility IS a scheduling resource: profiles, blocks and bookings key
 * on the resource id and sit on the resource's branch node.
 */

const ts = () => p.datetime().columnType("timestamptz");
const num = () => p.double().$type<number>().runtimeType("number");

/** Hours, pricing, public-booking rules and notes of a space (null fields inherit). */
export const ProfileRow = defineEntity({
  name: "ProfileRow",
  tableName: "facility_profiles",
  filters: scopedFilters(),
  properties: {
    resourceId: publicIdPk("resource").fieldName("resource_id"),
    ...scopedColumns(),
    openingHours: p.json<WeeklyHours | null>().nullable(),
    pricing: p.json<FacilityPricing | null>().nullable(),
    publicBooking: p.json<PublicBookingRules>(),
    notes: p.text().nullable(),
    version: p.integer(),
    updatedAt: ts(),
  },
});

/** A blackout or maintenance window on a space (and everything under it). */
export const BlockRow = defineEntity({
  name: "BlockRow",
  tableName: "facility_blocks",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("facilityBlock"),
    ...scopedColumns(),
    resourceId: publicIdRef("resource"),
    kind: p.text(),
    reason: p.text(),
    startsAt: ts(),
    endsAt: ts(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    removedAt: ts().nullable(),
  },
});

/** A hold (academy use) or a hire (member / external), checked against sessions. */
export const BookingRow = defineEntity({
  name: "BookingRow",
  tableName: "facility_bookings",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("facilityBooking"),
    ...scopedColumns(),
    resourceId: publicIdRef("resource"),
    kind: p.text(),
    status: p.text(),
    title: p.text(),
    startsAt: ts(),
    endsAt: ts(),
    headcount: p.integer(),
    customerKind: p.text(),
    customerUserId: publicIdRef("user").nullable(),
    customerName: p.text(),
    customerEmail: p.text().nullable(),
    customerPhone: p.text().nullable(),
    quote: p.json<FacilityQuote | null>().nullable(),
    orderId: p.text().nullable(),
    orderNumber: p.text().nullable(),
    orderPaid: p.boolean(),
    source: p.text(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    cancelledAt: ts().nullable(),
    cancelReason: p.text().nullable(),
    version: p.integer(),
    /** Set on an occurrence of a recurring hire. */
    seriesId: publicIdRef("hireSeries").nullable(),
    /** Refundable deposit, integer minor units (0 = none). none|pending|held|released|kept. */
    depositMinor: p.integer().default(0),
    depositStatus: p.text().default("none"),
    depositSettledAt: ts().nullable(),
    depositSettledBy: publicIdRef("user").nullable(),
    depositNote: p.text().nullable(),
  },
});

/** A recurring hire: the weekly rule; its occurrences are bookings carrying `seriesId`. */
export const HireSeriesRow = defineEntity({
  name: "HireSeriesRow",
  tableName: "facility_hire_series",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("hireSeries"),
    ...scopedColumns(),
    resourceId: publicIdRef("resource"),
    title: p.text(),
    status: p.text(),
    rule: p.json<HireSeriesRule>(),
    headcount: p.integer(),
    customerKind: p.text(),
    customerUserId: publicIdRef("user").nullable(),
    customerName: p.text(),
    customerEmail: p.text().nullable(),
    customerPhone: p.text().nullable(),
    depositMinor: p.integer(),
    currency: p.text().nullable(),
    skippedDates: p.json<string[]>(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    cancelledAt: ts().nullable(),
    cancelReason: p.text().nullable(),
    version: p.integer(),
  },
});

/**
 * The draft of a venue's shape (Venue in 3D, ADR 0058): one `VenueModel` document per venue resource.
 * Places only, never a person (D7).
 */
export const VenueModelRow = defineEntity({
  name: "VenueModelRow",
  tableName: "venue_models",
  filters: scopedFilters(),
  properties: {
    venueId: publicIdPk("resource").fieldName("venue_id"),
    ...scopedColumns(),
    draft: p.json<VenueModel>(),
    draftVersion: p.integer(),
    publishedVersion: p.integer().nullable(),
    updatedBy: publicIdRef("user"),
    updatedAt: ts(),
  },
});

/** A published version of a venue's shape; append-only (restoring publishes a new version). */
export const VenueVersionRow = defineEntity({
  name: "VenueVersionRow",
  tableName: "venue_versions",
  filters: scopedFilters(),
  properties: {
    venueId: publicIdPk("resource").fieldName("venue_id"),
    version: p.integer().primary(),
    ...scopedColumns(),
    model: p.json<VenueModel>(),
    note: p.text().nullable(),
    restoredFrom: p.integer().nullable(),
    publishedBy: publicIdRef("user"),
    publishedAt: ts(),
  },
});

/**
 * The virtual tour of a venue on the academy's website (LV9, ACA-1496; flag `facilities.venueTour`): which spaces of
 * the published model the academy shows, one row per venue (no row = no tour). Places only, never a person.
 */
export const VenueTourRow = defineEntity({
  name: "VenueTourRow",
  tableName: "venue_tours",
  filters: scopedFilters(),
  properties: {
    venueId: publicIdPk("resource").fieldName("venue_id"),
    ...scopedColumns(),
    published: p.boolean(),
    /** Model space ids (not schedule ids), each once. */
    spaceIds: p.json<string[]>(),
    showLocation: p.boolean(),
    version: p.integer(),
    updatedBy: publicIdRef("user"),
    updatedAt: ts(),
  },
});

/**
 * A camera planned on a venue's published plan (LV13, ACA-1499; flag `facilities.cameraPlan`): where it would stand,
 * how it would look and the plan space it is meant for. Planning only: nothing records or connects. No person.
 */
export const PlannedCameraRow = defineEntity({
  name: "PlannedCameraRow",
  tableName: "venue_planned_cameras",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("plannedCamera"),
    ...scopedColumns(),
    venueId: publicIdRef("resource"),
    name: p.text(),
    /** A space id of the venue model (not a schedule id). */
    spaceId: p.text(),
    /** Plan metres from the plan's left edge. */
    xM: num().fieldName("x_m"),
    /** Plan metres from the plan's top edge. */
    yM: num().fieldName("y_m"),
    heightM: num(),
    tiltDeg: num(),
    headingDeg: num(),
    lensDeg: num(),
    /** recorder | own_stream | phone */
    feed: p.text(),
    mountedOn: p.text().nullable(),
    version: p.integer(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    updatedBy: publicIdRef("user"),
    updatedAt: ts(),
  },
});

/**
 * Venue income, slice 2 (wave 6; flag `facilities.hireIncome`): the terms of a space for hire, one row per space
 * (no row = not for hire). Integer minor units elsewhere; no hirer data here (that arrives with quotes, slice 3).
 */
export const HireTermsRow = defineEntity({
  name: "HireTermsRow",
  tableName: "hire_terms",
  filters: scopedFilters(),
  properties: {
    resourceId: publicIdPk("resource").fieldName("resource_id"),
    ...scopedColumns(),
    ending: p.text(),
    minMinutes: p.integer(),
    maxMinutes: p.integer().nullable(),
    leadMinHours: p.integer(),
    leadMaxDays: p.integer(),
    version: p.integer(),
    updatedBy: publicIdRef("user"),
    updatedAt: ts(),
  },
});

/** One extra the academy offers with a hire (floodlights, goods, a referee, a room); price in integer minor units. */
export const HireExtraRow = defineEntity({
  name: "HireExtraRow",
  tableName: "hire_extras",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("hireExtra"),
    ...scopedColumns(),
    name: p.text(),
    kind: p.text(),
    priceMinor: p.integer(),
    unit: p.text(),
    /** Resource public ids the extra is offered on; empty = every space for hire. */
    spaceIds: p.json<string[]>(),
    active: p.boolean(),
    version: p.integer(),
    createdBy: publicIdRef("user"),
    updatedBy: publicIdRef("user"),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

/** A line of a stored quote: the pure line plus a free name for every kind but a hire (never a hirer's detail). */
export type HireQuoteLineRecord = HireQuoteLine & { name?: string };

/**
 * Venue income, slice 3 (wave 6; flag `facilities.hireIncome`): one quote (a hire, a sponsorship, a group deal or another
 * one-off), numbered QT-<year>-NNNN per academy and year (`hire_quote_counters`, written with SQL in the insert's
 * transaction, so it has no entity). Integer minor units. The hirer's name, organisation, email and phone are personal data.
 */
export const HireQuoteRow = defineEntity({
  name: "HireQuoteRow",
  tableName: "hire_quotes",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("hireQuote"),
    ...scopedColumns(),
    number: p.text(),
    year: p.integer(),
    kind: p.text(),
    status: p.text(),
    spaceId: publicIdRef("resource").nullable(),
    startsAt: ts().nullable(),
    endsAt: ts().nullable(),
    lines: p.json<HireQuoteLineRecord[]>(),
    vatMode: p.text(),
    vatRateBps: p.integer(),
    depositMinor: p.integer(),
    payToConfirmBps: p.integer(),
    totals: p.json<QuoteTotals>(),
    currency: p.text(),
    validUntil: ts(),
    hirerName: p.text(),
    hirerOrganisation: p.text().nullable(),
    hirerEmail: p.text(),
    hirerPhone: p.text().nullable(),
    minorsTakePart: p.boolean(),
    replacedBy: publicIdRef("hireQuote").nullable(),
    version: p.integer(),
    createdBy: publicIdRef("user"),
    updatedBy: publicIdRef("user"),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

/** What an off-peak price suggestion rests on: counts only (space-money-core.ts `SuggestionBasis`). */
export interface PriceSuggestionBasisRecord {
  from: string;
  to: string;
  offPeakAvailableMinutes: number;
  offPeakUsedMinutes: number;
  offPeakUtilisationBps: number;
  /** Weekdays, 0 = Sunday. */
  quietWeekdays: number[];
}

/**
 * Use and money by space (ACA-1495; flag `facilities.spaceMoney` and the `payments` money gate): one off-peak price
 * suggestion for a space. Never applies itself: a manager proposes a price, another manager approves it (the space's
 * price changes in the same transaction). Integer minor units and basis points; the people are user ids only.
 */
export const PriceSuggestionRow = defineEntity({
  name: "PriceSuggestionRow",
  tableName: "space_price_suggestions",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("priceSuggestion"),
    ...scopedColumns(),
    spaceId: publicIdRef("resource"),
    status: p.text(),
    direction: p.text(),
    currency: p.text(),
    currentMinor: p.integer(),
    suggestedMinor: p.integer(),
    changeBps: p.integer(),
    basis: p.json<PriceSuggestionBasisRecord>(),
    note: p.text(),
    aiGenerated: p.boolean(),
    profileVersion: p.integer(),
    proposedMinor: p.integer().nullable(),
    proposedBy: publicIdRef("user").nullable(),
    proposedAt: ts().nullable(),
    decidedBy: publicIdRef("user").nullable(),
    decidedAt: ts().nullable(),
    appliedProfileVersion: p.integer().nullable(),
    expiresAt: ts(),
    version: p.integer(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

/** An extra a package's price includes, with its count. */
export interface PackageIncludedRecord {
  extraId: string;
  count: number;
}

/**
 * Events and parties packages (ACA-1498, LV12; flag `facilities.eventPackages` on top of `facilities.hireIncome`, and the
 * `payments` money gate): a packaged event or party: spaces of one branch, a set length, a VAT-included price in integer
 * minor units, the extras included, the most guests, an optional own deposit. No personal data.
 */
export const HirePackageRow = defineEntity({
  name: "HirePackageRow",
  tableName: "hire_packages",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("hirePackage"),
    ...scopedColumns(),
    name: p.text(),
    kind: p.text(),
    durationMinutes: p.integer(),
    priceMinor: p.integer(),
    currency: p.text(),
    maxGuests: p.integer(),
    depositMinor: p.integer().nullable(),
    /** Resource public ids of the spaces it can be held in. */
    spaceIds: p.json<string[]>(),
    included: p.json<PackageIncludedRecord[]>(),
    active: p.boolean(),
    version: p.integer(),
    createdBy: publicIdRef("user"),
    updatedBy: publicIdRef("user"),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

/**
 * The sale of one hire quote made from a package (ACA-1498): the package and the version it was priced on, the guests,
 * the academy's approval (a second manager, anyone under 18 taking part), the space held while a pay link is out, the
 * commerce guest invoice behind the link and the payment. Ids, counts and minor units only.
 */
export const HirePackageSaleRow = defineEntity({
  name: "HirePackageSaleRow",
  tableName: "hire_package_sales",
  filters: scopedFilters(),
  properties: {
    quoteId: publicIdPk("hireQuote").fieldName("quote_id"),
    ...scopedColumns(),
    packageId: publicIdRef("hirePackage"),
    packageVersion: p.integer(),
    guests: p.integer(),
    state: p.text(),
    quoteCreatedBy: publicIdRef("user"),
    approvedBy: publicIdRef("user").nullable(),
    approvedAt: ts().nullable(),
    bookingId: publicIdRef("facilityBooking").nullable(),
    invoiceId: publicIdRef("invoice").nullable(),
    linkCount: p.integer(),
    linkIssuedAt: ts().nullable(),
    paidAt: ts().nullable(),
    paidMinor: p.integer().nullable(),
    version: p.integer(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

// The former `facility_settings` row moved to the Settings Service (./settings.ts, row 2.8).

export const ENTITIES = [
  ProfileRow,
  BlockRow,
  BookingRow,
  HireSeriesRow,
  VenueModelRow,
  VenueVersionRow,
  VenueTourRow,
  PlannedCameraRow,
  HireTermsRow,
  HireExtraRow,
  HireQuoteRow,
  PriceSuggestionRow,
  HirePackageRow,
  HirePackageSaleRow,
];
export type Profile = InferEntity<typeof ProfileRow>;
export type Block = InferEntity<typeof BlockRow>;
export type Booking = InferEntity<typeof BookingRow>;
export type HireSeries = InferEntity<typeof HireSeriesRow>;
export type VenueModelRecord = InferEntity<typeof VenueModelRow>;
export type VenueVersion = InferEntity<typeof VenueVersionRow>;
export type VenueTourRecord = InferEntity<typeof VenueTourRow>;
export type PlannedCameraRecord = InferEntity<typeof PlannedCameraRow>;
export type HireTermsRecord = InferEntity<typeof HireTermsRow>;
export type HireExtraRecord = InferEntity<typeof HireExtraRow>;
export type HireQuoteRecord = InferEntity<typeof HireQuoteRow>;
export type PriceSuggestionRecord = InferEntity<typeof PriceSuggestionRow>;
export type HirePackageRecord = InferEntity<typeof HirePackageRow>;
export type HirePackageSaleRecord = InferEntity<typeof HirePackageSaleRow>;
