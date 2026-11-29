import { Topic } from "encore.dev/pubsub";

/*
 * facilities' events.
 *
 * `facility-occupancy-changed` v1 — a booking or block was created, changed or cancelled.
 * scheduling keeps its `facility_slots` read model from it, so sessions can't be placed on a
 * hired, held or closed space. `live: false` removes the slot.
 *
 * `booking-created` v1 — a hire (or hold) was booked. commerce (agent-be-money) opens the
 * order for a member hire (`awaitsPayment`), keyed by `bookingId` so redelivery is safe, and
 * answers through facilities' internal `confirmBookingPayment` / `attachBookingOrder`.
 */
export interface FacilityOccupancyChangedV1 {
  version: 1;
  tenantId: string;
  /** fbk_… or fbl_… */
  id: string;
  kind: "booking" | "block";
  resourceId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  headcount: number;
  live: boolean;
  occurredAt: string;
}

export const facilityOccupancyChanged = new Topic<FacilityOccupancyChangedV1>(
  "facility-occupancy-changed",
  { deliveryGuarantee: "at-least-once" },
);

export interface BookingCreatedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  bookingId: string;
  resourceId: string;
  kind: "hold" | "hire";
  status: string;
  title: string;
  startsAt: string;
  endsAt: string;
  headcount: number;
  /** member | external | internal */
  customerKind: string;
  /** Set for member hires (the payer). */
  customerUserId: string | null;
  /** Hires: the price when booked, integer minor units, before tax. */
  quote: { currency: string; totalMinor: number; minutes: number } | null;
  /** A member hire waits for payment through a commerce order. */
  awaitsPayment: boolean;
  /**
   * A refundable deposit taken with the hire, integer minor units (row 2.34). commerce adds it
   * as its own order line; absent or 0 = none. Additive, so the event stays v1.
   */
  depositMinor?: number;
  occurredAt: string;
}

export const bookingCreated = new Topic<BookingCreatedV1>("booking-created", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `booking-cancelled` v1 — a booking was cancelled. commerce voids the booking's unpaid order
 * (a paid one is refunded from the order first; facilities refuses to cancel it until then).
 */
export interface BookingCancelledV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  bookingId: string;
  orderId: string | null;
  reason: string;
  occurredAt: string;
}

export const bookingCancelled = new Topic<BookingCancelledV1>("booking-cancelled", {
  deliveryGuarantee: "at-least-once",
});
