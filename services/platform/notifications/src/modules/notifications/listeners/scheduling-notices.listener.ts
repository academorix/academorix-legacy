import { bookingIntents, privateSessionIntents, type NotificationIntent } from "@academorix/domain";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { scheduling } from "~encore/clients";

import {
  privateBookingChanged,
  sessionBookingChanged,
  type PrivateBookingChangedV1,
  type SessionBookingChangedV1,
} from "../../../../../../academorix/operations/scheduling/src/infra/topics";
import { authAs } from "#lib/synthetic-auth";
import { deliverIntent } from "../services/core.service";
import { guardiansOf } from "./subscriptions.listener";

/*
 * Scheduling events → intents (notification gaps audit, 2026-11-11).
 *
 *   scheduling.private-booking-changed   a private session was requested, proposed, accepted,
 *       cancelled or marked no-show → the athletes' guardians and the coach, in-app + push, never
 *       the person who did it. No child name, no price.
 *   scheduling.session-booking-changed   a seat on a bookable session was taken or given back →
 *       the athlete's guardians, in-app + push. One notice per booking: when the event says the
 *       booking is funded (`fundedNotice`, the academy's `booking.funding` = entitlements),
 *       commerce's `entitlement-notice` is the family's notice (spec 058 E.29) and this one is
 *       skipped; otherwise this seat notice is the only one (commerce stages none).
 *
 * Recipients are resolved server-side inside the tenant (guardian links, the coach's staff
 * record), never from the event's request. Family delivery goes through `deliverIntent`, so an
 * academy in setup mode or a sandbox reaches families in-app only. A failed lookup or delivery
 * for one recipient never stops the rest.
 */

const PRIVATE_CHANGE = {
  requested: "requested",
  proposed: "proposed",
  booked: "accepted",
  cancelled: "cancelled",
  no_show: "no_show",
} as const;

/** The intents for a private-session change given its resolved recipients (pure; tested). */
export function privateBookingIntents(
  m: PrivateBookingChangedV1,
  guardianUserIds: readonly string[],
  coachUserIds: readonly string[],
): NotificationIntent[] {
  return privateSessionIntents({
    bookingId: m.bookingId,
    dedupeKey: m.dedupeKey,
    change: PRIVATE_CHANGE[m.kind],
    startsAt: m.startsAt,
    // Never the person who did it: they know.
    guardianUserIds: guardianUserIds.filter((u) => u !== m.actorUserId),
    coachUserIds: coachUserIds.filter((u) => u !== m.actorUserId),
    at: m.occurredAt,
  });
}

export async function onPrivateBooking(m: PrivateBookingChangedV1): Promise<void> {
  if (m.version !== 1) return;
  const guardians = [...(await guardiansOf(m.tenantId, m.athleteIds)).values()].flat();
  let coaches: string[] = [];
  try {
    const { users } = await scheduling.staffUsers(
      { staffIds: [m.staffId] },
      { authData: authAs({ tenantID: m.tenantId, name: "Notifications" }) },
    );
    coaches = users.map((u) => u.userId);
  } catch (e) {
    warn("private session coach not resolved", {
      error: e instanceof Error ? e.constructor.name : "error",
    });
  }
  for (const intent of privateBookingIntents(m, guardians, coaches))
    await deliverIntent(m.tenantId, intent).catch((e: unknown) =>
      warn("private session notice not delivered", {
        error: e instanceof Error ? e.constructor.name : "error",
      }),
    );
}

export const _privateBookings = new Subscription(
  privateBookingChanged,
  "notifications-private-bookings",
  { handler: onPrivateBooking },
);

export async function onSessionBooking(m: SessionBookingChangedV1): Promise<void> {
  if (m.version !== 1) return;
  // A funded booking is told by commerce's notice (subscriptions.ts `onEntitlementNotice`).
  if (m.fundedNotice === true) return;
  const guardians = (await guardiansOf(m.tenantId, [m.athleteId])).get(m.athleteId) ?? [];
  if (!guardians.length) return;
  let title = "Session";
  try {
    const info = await scheduling.sessionInfo(
      { eventId: m.eventId },
      { authData: authAs({ tenantID: m.tenantId, name: "Notifications" }) },
    );
    title = info.event.title || title;
  } catch (e) {
    warn("booked session not resolved", {
      error: e instanceof Error ? e.constructor.name : "error",
    });
  }
  const intents = bookingIntents({
    kind: m.kind === "cancelled" ? "cancelled" : "confirmed",
    bookingId: m.bookingId,
    dedupeKey: m.dedupeKey,
    eventId: m.eventId,
    title,
    startsAt: m.startsAt,
    athleteId: m.athleteId,
    guardianUserIds: guardians,
    at: m.occurredAt,
  });
  for (const intent of intents)
    await deliverIntent(m.tenantId, intent).catch((e: unknown) =>
      warn("booking notice not delivered", {
        error: e instanceof Error ? e.constructor.name : "error",
      }),
    );
}

export const _sessionBookings = new Subscription(
  sessionBookingChanged,
  "notifications-session-bookings",
  { handler: onSessionBooking },
);
