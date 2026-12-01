import { fromPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { notifications, scheduling, settings } from "~encore/clients";

import {
  sessionBookingChanged,
  type SessionBookingChangedV1,
} from "../../../../../../academorix/operations/scheduling/src/infra/topics";
import {
  oneOff,
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/operations/scheduling/src/__tests__/test-world";
import { idem } from "#lib/testing";
import { onSessionBookingChanged } from "../../../../../../academorix/money/commerce/src/modules/entitlements/listeners/consumption.listener";
import { grantUnits } from "../../../../../../academorix/money/commerce/src/modules/entitlements/services/units.service";
import {
  entitlementNotice,
  type EntitlementNoticeV1,
} from "../../../../../../academorix/money/commerce/src/infra/topics";
import {
  systemActor,
  writeOp,
} from "../../../../../../academorix/money/commerce/src/modules/commerce/services/op.service";
import { getOrm as commerceOrm } from "../../../../../../academorix/money/commerce/src/database/orm";
import { onSessionBooking } from "../listeners/scheduling-notices.listener";
import { onEntitlementNotice, onGuardianLinks } from "../listeners/subscriptions.listener";

/*
 * One booking notice per booking (owner decision, run2/15-18 merge). Scheduling's seat notice and
 * commerce's funded-booking notice (spec 058 E.29) share `schedule.booking_confirmed` /
 * `schedule.booking_cancelled`; `session-booking-changed` says which one tells the family
 * (`fundedNotice`). `encore test` doesn't deliver Pub/Sub, so the test captures what scheduling
 * and commerce publish and hands every message to every subscriber, twice (at-least-once).
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

let w: OpsWorld;
const athlete = () => w.u10.athletes[0]!;

const funding = (value: "off" | "entitlements") =>
  settings.putValue(
    { idempotencyKey: idem(), scope: "tenant", key: "booking.funding", value },
    { authData: w.owner },
  );

/** What the services published while `run` ran (nothing reaches a subscriber by itself). */
async function capture(run: () => Promise<void>) {
  const seat = vi.spyOn(sessionBookingChanged, "publish").mockResolvedValue("msg");
  const funded = vi.spyOn(entitlementNotice, "publish").mockResolvedValue("msg");
  try {
    await run();
    return {
      events: seat.mock.calls.map((c) => c[0] as SessionBookingChangedV1),
      notices: funded.mock.calls.map((c) => c[0] as EntitlementNoticeV1),
    };
  } finally {
    seat.mockRestore();
    funded.mockRestore();
  }
}

/** Deliver like Pub/Sub would: every subscriber of each message, twice. */
async function deliver(
  out: { events: SessionBookingChangedV1[]; notices: EntitlementNoticeV1[] },
  commerceToo = false,
) {
  for (let i = 0; i < 2; i++) {
    for (const m of out.events) {
      await onSessionBooking(m);
      if (commerceToo) await onSessionBookingChanged(m);
    }
    for (const n of out.notices) await onEntitlementNotice(n);
  }
}

/** The guardian's schedule inbox entries for one booking. */
async function inbox(bookingId: string) {
  const { items } = await notifications.notifications(
    { category: "schedule", limit: 100 },
    { authData: w.guardian },
  );
  return items.filter((n) => n.data.bookingId === bookingId);
}

const fundingStatus = async (bookingId: string) =>
  withTenant(await commerceOrm(), { tenantID: w.tenantId }, async (em) => {
    const rows = await em.execute<{ status: string }[]>(
      `SELECT status FROM booking_fundings WHERE tenant_id = ${T} AND booking_id = ?`,
      [fromPublicId("sessionBooking", bookingId)],
    );
    return rows[0]?.status ?? null;
  });

/** As if `confirmFunding` failed after the seat committed: the funding is still a hold. */
const leaveHeld = async (bookingId: string) =>
  withTenant(await commerceOrm(), { tenantID: w.tenantId }, (em) =>
    em.execute(
      `UPDATE booking_fundings SET status = 'held', hold_expires_at = now() + interval '1 hour'
        WHERE tenant_id = ${T} AND booking_id = ?`,
      [fromPublicId("sessionBooking", bookingId)],
      "run",
    ),
  );

beforeAll(async () => {
  w = await opsWorld("nbk");
  await onGuardianLinks({
    version: 1,
    dedupeKey: "gl-booking-notices",
    tenantId: w.tenantId,
    athleteId: athlete(),
    userId: w.guardian.userID!,
    kind: "linked",
    childCount: 1,
    occurredAt: new Date().toISOString(),
  });
  await writeOp(
    systemActor(w.tenantId, "Test grant"),
    { op: "testGrant", key: `test-grant:${w.tenantId}`, request: {} },
    (tx) =>
      grantUnits(tx, {
        key: `test:booking-notices:${w.tenantId}`,
        source: "pack",
        athleteUuid: fromPublicId("athlete", athlete()),
        payerUuid: fromPublicId("user", w.guardian.userID!),
        units: 5,
        validFrom: new Date().toISOString().slice(0, 10),
        expiresOn: null,
      }),
  );
});

afterEach(async () => {
  await funding("off");
});

async function bookableSession(days: number) {
  const id = await oneOff(w, days, "17:00");
  await scheduling.setSessionBooking(
    { idempotencyKey: idem(), id, bookable: true, capacity: 3 },
    { authData: w.owner },
  );
  return id;
}

const book = (session: string) =>
  scheduling.bookSession(
    { idempotencyKey: idem(), id: session, athleteId: athlete() },
    { authData: w.guardian },
  );

const cancel = (bookingId: string) =>
  scheduling.cancelSessionBooking(
    { idempotencyKey: idem(), id: bookingId },
    { authData: w.guardian },
  );

describe("one notice per booking (seat notice vs funded-booking notice)", () => {
  it("funding off (the default): exactly the seat notice for the booking and for its cancel", async () => {
    const session = await bookableSession(5);
    let bookingId = "";
    const booked = await capture(async () => {
      bookingId = (await book(session)).id;
    });
    expect(booked.events).toHaveLength(1);
    expect(booked.events[0]).toMatchObject({ kind: "booked", fundedNotice: false });
    // Commerce has no funding for a seat-only booking: it stages no notice.
    expect(booked.notices).toEqual([]);
    expect(await fundingStatus(bookingId)).toBeNull();
    await deliver(booked);

    const cancelled = await capture(async () => {
      await cancel(bookingId);
    });
    expect(cancelled.events[0]).toMatchObject({ kind: "cancelled", fundedNotice: false });
    expect(cancelled.notices).toEqual([]);
    const settled = await capture(() => deliver(cancelled, true));
    expect(settled.notices).toEqual([]);

    const mine = await inbox(bookingId);
    expect(mine.map((n) => n.kind).sort()).toEqual(["booking_cancelled", "booking_confirmed"]);
    for (const n of mine) {
      expect(n.data).toMatchObject({ bookingId, eventId: session });
      expect(n.data.title).toBeTruthy();
      expect(n.data.source ?? n.data.outcome ?? null).toBeNull();
    }
  });

  it("funding on: exactly commerce's funded notice, with the seat fields and what pays", async () => {
    await funding("entitlements");
    const session = await bookableSession(6);
    let bookingId = "";
    const booked = await capture(async () => {
      bookingId = (await book(session)).id;
    });
    expect(booked.events[0]).toMatchObject({ kind: "booked", fundedNotice: true });
    expect(booked.notices.filter((n) => n.bookingId === bookingId).map((n) => n.kind)).toEqual([
      "booking_confirmed",
    ]);
    expect(await fundingStatus(bookingId)).toBe("reserved");
    await deliver(booked);

    const cancelled = await capture(async () => {
      await cancel(bookingId);
    });
    expect(cancelled.events[0]).toMatchObject({ kind: "cancelled", fundedNotice: true });
    expect(cancelled.notices.filter((n) => n.bookingId === bookingId).map((n) => n.kind)).toEqual([
      "booking_cancelled",
    ]);
    // The event path finds the funding already released: no second notice.
    const replayed = await capture(() => deliver(cancelled, true));
    expect(replayed.notices.filter((n) => n.bookingId === bookingId)).toEqual([]);
    expect(await fundingStatus(bookingId)).toBe("released");

    const mine = await inbox(bookingId);
    expect(mine.map((n) => n.kind).sort()).toEqual(["booking_cancelled", "booking_confirmed"]);
    const confirmed = mine.find((n) => n.kind === "booking_confirmed")!;
    expect(confirmed.data).toMatchObject({
      bookingId,
      eventId: session,
      source: "credits",
      units: 1,
    });
    expect(confirmed.data.title).toBeTruthy();
    expect(confirmed.data.startsAt).toBeTruthy();
    expect(confirmed.title).toBe("Booking confirmed");
    expect(confirmed.body).toContain("session credit");
    const gone = mine.find((n) => n.kind === "booking_cancelled")!;
    expect(gone.data).toMatchObject({ bookingId, eventId: session, outcome: "released" });
  });

  it("funded when booked, funding off when cancelled: one cancel notice (the seat's), units back", async () => {
    await funding("entitlements");
    const session = await bookableSession(7);
    let bookingId = "";
    const booked = await capture(async () => {
      bookingId = (await book(session)).id;
    });
    await deliver(booked);
    await funding("off");

    const cancelled = await capture(async () => {
      await cancel(bookingId);
    });
    expect(cancelled.events[0]).toMatchObject({ kind: "cancelled", fundedNotice: false });
    expect(cancelled.notices).toEqual([]);
    // Commerce settles the funding from the event and stages no notice of its own.
    const settled = await capture(() => deliver(cancelled, true));
    expect(settled.notices.filter((n) => n.bookingId === bookingId)).toEqual([]);
    expect(await fundingStatus(bookingId)).toBe("released");

    const mine = await inbox(bookingId);
    expect(mine.map((n) => n.kind).sort()).toEqual(["booking_cancelled", "booking_confirmed"]);
    expect(mine.find((n) => n.kind === "booking_confirmed")!.data.source).toBe("credits");
    expect(mine.find((n) => n.kind === "booking_cancelled")!.data.outcome ?? null).toBeNull();
  });

  it("funding still held (its confirmation missed) when cancelled: exactly one cancel notice", async () => {
    await funding("entitlements");
    const session = await bookableSession(8);
    let bookingId = "";
    const booked = await capture(async () => {
      bookingId = (await book(session)).id;
    });
    expect(booked.events[0]).toMatchObject({ kind: "booked", fundedNotice: true });
    await leaveHeld(bookingId);

    // The family cancels before the booked event confirms the hold.
    const cancelled = await capture(async () => {
      await cancel(bookingId);
    });
    expect(cancelled.events[0]).toMatchObject({ kind: "cancelled", fundedNotice: true });
    expect(cancelled.notices.filter((n) => n.bookingId === bookingId).map((n) => n.kind)).toEqual([
      "booking_cancelled",
    ]);
    expect(await fundingStatus(bookingId)).toBe("released");

    // The late booked event and the cancelled event both find the funding settled.
    const late = await capture(() =>
      deliver({ events: [...booked.events, ...cancelled.events], notices: [] }, true),
    );
    expect(late.notices.filter((n) => n.bookingId === bookingId)).toEqual([]);
    await deliver({ events: [], notices: cancelled.notices });

    const mine = await inbox(bookingId);
    expect(mine.map((n) => n.kind)).toEqual(["booking_cancelled"]);
    expect(mine[0]!.data).toMatchObject({ bookingId, eventId: session, outcome: "released" });
  });
});
