import { publicIdPk, publicIdRef, scopedColumns, scopedFilters } from "@academorix/db";
import type {
  FacilityPricing,
  FacilityQuote,
  HireSeriesRule,
  PublicBookingRules,
  WeeklyHours,
} from "@academorix/domain";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * facilities' tables. A facility IS a scheduling resource: profiles, blocks and bookings key
 * on the resource id and sit on the resource's branch node.
 */

const ts = () => p.datetime().columnType("timestamptz");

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

// The former `facility_settings` row moved to the Settings Service (./settings.ts, row 2.8).

export const ENTITIES = [ProfileRow, BlockRow, BookingRow, HireSeriesRow];
export type Profile = InferEntity<typeof ProfileRow>;
export type Block = InferEntity<typeof BlockRow>;
export type Booking = InferEntity<typeof BookingRow>;
export type HireSeries = InferEntity<typeof HireSeriesRow>;
