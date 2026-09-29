import {
  publicIdPk,
  publicIdRef,
  scopedColumns,
  scopedFilters,
  tenantFilters,
} from "@academorix/db";
import type {
  FacilityPricing,
  FacilityQuote,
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
  },
});

/** The academy switch for app booking, and the billing currency prices must use. */
export const SettingsRow = defineEntity({
  name: "SettingsRow",
  tableName: "facility_settings",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    publicBookingEnabled: p.boolean(),
    currency: p.text(),
    version: p.integer(),
    updatedAt: ts(),
  },
});

export const ENTITIES = [ProfileRow, BlockRow, BookingRow, SettingsRow];
export type Profile = InferEntity<typeof ProfileRow>;
export type Block = InferEntity<typeof BlockRow>;
export type Booking = InferEntity<typeof BookingRow>;
