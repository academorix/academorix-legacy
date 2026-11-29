import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { scheduling } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { SessionWaitlistRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { oneOff, opsWorld, type OpsWorld } from "../../../__tests__/test-world";
import { offerFreeSeats } from "../actions/waitlist";

/*
 * Spec 058 E.39: a full session takes a waitlist; a freed seat is offered to the first family in
 * line and held for them (nobody else can book it), booking accepts the offer, a declined or
 * lapsed offer moves to the next family, and families only see their own place.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let w: OpsWorld;
let session = "";
const mine = () => w.u10.athletes[0]!; // guardian's child
const theirs = () => w.u10.athletes[1]!; // otherGuardian's child
const third = () => w.u10.athletes[2]!; // booked by the desk

beforeAll(async () => {
  w = await opsWorld("swl");
  session = await oneOff(w, 6, "17:00");
  await scheduling.setSessionBooking(
    { idempotencyKey: idem(), id: session, bookable: true, capacity: 1 },
    { authData: w.owner },
  );
});

describe("session waitlists", () => {
  it("only a full session takes a waitlist", async () => {
    expect(
      await code(
        scheduling.joinSessionWaitlist(
          { idempotencyKey: idem(), id: session, athleteId: mine() },
          { authData: w.guardian },
        ),
      ),
    ).toBe("failed_precondition");
  });

  let booked = "";
  let place = "";
  it("joins in order once the session is full; families see their own place only", async () => {
    booked = (
      await scheduling.bookSession(
        { idempotencyKey: idem(), id: session, athleteId: third() },
        { authData: w.owner },
      )
    ).id;
    const first = await scheduling.joinSessionWaitlist(
      { idempotencyKey: idem(), id: session, athleteId: mine() },
      { authData: w.guardian },
    );
    place = first.id;
    expect(first).toMatchObject({ status: "waiting", position: 1 });
    const second = await scheduling.joinSessionWaitlist(
      { idempotencyKey: idem(), id: session, athleteId: theirs() },
      { authData: w.otherGuardian },
    );
    expect(second).toMatchObject({ status: "waiting", position: 2 });
    expect(
      await code(
        scheduling.joinSessionWaitlist(
          { idempotencyKey: idem(), id: session, athleteId: theirs() },
          { authData: w.guardian },
        ),
      ),
    ).toBe("permission_denied");
    const own = await scheduling.sessionWaitlist({ id: session }, { authData: w.guardian });
    expect(own.waiting).toBe(2);
    expect(own.entries.map((x) => x.athleteId)).toEqual([mine()]);
    const all = await scheduling.sessionWaitlist({ id: session }, { authData: w.owner });
    expect(all.entries).toHaveLength(2);
  });

  it("a freed seat is offered to the first in line and held for them", async () => {
    await scheduling.cancelSessionBooking(
      { idempotencyKey: idem(), id: booked },
      { authData: w.owner },
    );
    const own = await scheduling.sessionWaitlist({ id: session }, { authData: w.guardian });
    expect(own.entries[0]).toMatchObject({ status: "offered", position: null });
    expect(own.entries[0]!.offerExpiresAt).not.toBeNull();
    // The held seat isn't anyone else's to book.
    expect(
      await code(
        scheduling.bookSession(
          { idempotencyKey: idem(), id: session, athleteId: theirs() },
          { authData: w.otherGuardian },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("declining moves the offer to the next family; booking accepts it", async () => {
    await scheduling.leaveSessionWaitlist(
      { idempotencyKey: idem(), id: place },
      { authData: w.guardian },
    );
    const next = await scheduling.sessionWaitlist({ id: session }, { authData: w.otherGuardian });
    expect(next.entries[0]).toMatchObject({ athleteId: theirs(), status: "offered" });
    const b = await scheduling.bookSession(
      { idempotencyKey: idem(), id: session, athleteId: theirs() },
      { authData: w.otherGuardian },
    );
    expect(b.status).toBe("booked");
    const rows = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(SessionWaitlistRow, { eventId: session as never }, { filters: { scope: false } }),
    );
    expect(rows.find((r) => r.athleteId === theirs())).toMatchObject({
      status: "accepted",
      bookingId: b.id,
    });
    expect(rows.find((r) => r.athleteId === mine())!.status).toBe("declined");
  });

  it("a lapsed offer expires and the seat goes to the next family", async () => {
    const s2 = await oneOff(w, 7, "18:00");
    await scheduling.setSessionBooking(
      { idempotencyKey: idem(), id: s2, bookable: true, capacity: 1 },
      { authData: w.owner },
    );
    const b = await scheduling.bookSession(
      { idempotencyKey: idem(), id: s2, athleteId: third() },
      { authData: w.owner },
    );
    for (const [athleteId, as] of [
      [mine(), w.guardian],
      [theirs(), w.otherGuardian],
    ] as const)
      await scheduling.joinSessionWaitlist(
        { idempotencyKey: idem(), id: s2, athleteId },
        { authData: as },
      );
    await scheduling.cancelSessionBooking(
      { idempotencyKey: idem(), id: b.id },
      { authData: w.owner },
    );
    // Make the first offer lapse, then sweep.
    await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
      const offered = await em.findOneOrFail(
        SessionWaitlistRow,
        { eventId: s2 as never, status: "offered" },
        { filters: { scope: false } },
      );
      offered.offerExpiresAt = new Date(Date.now() - 1000);
      await em.flush();
    });
    expect(await offerFreeSeats(w.tenantId, s2)).toBe(1);
    const rows = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(SessionWaitlistRow, { eventId: s2 as never }, { filters: { scope: false } }),
    );
    expect(rows.find((r) => r.athleteId === mine())!.status).toBe("expired");
    expect(rows.find((r) => r.athleteId === theirs())!.status).toBe("offered");
  });
});
