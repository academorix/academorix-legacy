import { beforeAll, describe, expect, it, vi } from "vitest";
import { scheduling } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { SessionBookingRow } from "../../../database/entities/entities";
import { sessionBookingChanged } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { oneOff, opsWorld, type OpsWorld } from "../../../__tests__/test-world";

/*
 * Session bookings (bookings.ts, spec 058 E.11 + the E.12 seat half): settings, booking and
 * cancelling, idempotent replays, who may book, the last seat under concurrency (50 runs,
 * exactly one success each), and tenant isolation.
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
const open = (capacity: number | null, bookable = true) =>
  scheduling.setSessionBooking(
    { idempotencyKey: idem(), id: session, bookable, capacity },
    { authData: w.owner },
  );

beforeAll(async () => {
  w = await opsWorld("sbk");
  session = await oneOff(w, 4, "17:00");
});

describe("session bookings", () => {
  it("a session doesn't take bookings until a manager opens it", async () => {
    expect(
      await code(
        scheduling.bookSession(
          { idempotencyKey: idem(), id: session, athleteId: w.u10.athletes[0]! },
          { authData: w.guardian },
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        scheduling.setSessionBooking(
          { idempotencyKey: idem(), id: session, bookable: true, capacity: 2 },
          { authData: w.guardian },
        ),
      ),
    ).toBe("permission_denied");
    expect(await code(open(0))).toBe("invalid_argument");
    expect(await open(2)).toMatchObject({ bookable: true, capacity: 2, booked: 0, left: 2 });
  });

  it("a guardian books their child once; a replay returns the same booking", async () => {
    const req = { idempotencyKey: idem(), id: session, athleteId: w.u10.athletes[0]! };
    const first = await scheduling.bookSession(req, { authData: w.guardian });
    expect(first).toMatchObject({ status: "booked", athleteId: w.u10.athletes[0] });
    expect(await scheduling.bookSession(req, { authData: w.guardian })).toEqual(first);
    expect(
      await code(
        scheduling.bookSession({ ...req, idempotencyKey: idem() }, { authData: w.guardian }),
      ),
    ).toBe("failed_precondition");
  });

  it("a guardian can't book someone else's child", async () => {
    expect(
      await code(
        scheduling.bookSession(
          { idempotencyKey: idem(), id: session, athleteId: w.u10.athletes[2]! },
          { authData: w.guardian },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("a full session refuses; the limit can't drop below the booked count", async () => {
    await scheduling.bookSession(
      { idempotencyKey: idem(), id: session, athleteId: w.u10.athletes[1]! },
      { authData: w.otherGuardian },
    );
    expect(
      await code(
        scheduling.bookSession(
          { idempotencyKey: idem(), id: session, athleteId: w.u10.athletes[2]! },
          { authData: w.owner },
        ),
      ),
    ).toBe("failed_precondition");
    expect(await code(open(1))).toBe("invalid_argument");
  });

  it("a family sees only its own child's booking; a manager sees all", async () => {
    const fam = await scheduling.sessionBookings({ id: session }, { authData: w.guardian });
    expect(fam.seats).toMatchObject({ booked: 2, left: 0 });
    expect(fam.bookings.map((b) => b.athleteId)).toEqual([w.u10.athletes[0]]);
    const all = await scheduling.sessionBookings({ id: session }, { authData: w.owner });
    expect(all.bookings).toHaveLength(2);
    expect(all.can.manage).toBe(true);
  });

  it("cancelling releases the seat and is a no-op the second time", async () => {
    const { bookings } = await scheduling.sessionBookings(
      { id: session },
      { authData: w.guardian },
    );
    const mine = bookings[0]!;
    expect(
      await code(
        scheduling.cancelSessionBooking(
          { idempotencyKey: idem(), id: mine.id },
          { authData: w.otherGuardian },
        ),
      ),
    ).toBe("not_found");
    const published = vi.spyOn(sessionBookingChanged, "publish").mockResolvedValue("msg");
    const c = await scheduling.cancelSessionBooking(
      { idempotencyKey: idem(), id: mine.id, reason: "Sick" },
      { authData: w.guardian },
    );
    expect(c).toMatchObject({ status: "cancelled", cancelReason: "Sick" });
    // Commerce judges a late cancel on `at`, so it is the cancel time, not the delivery time.
    expect(published).toHaveBeenCalledTimes(1);
    expect(published.mock.calls[0]![0]).toMatchObject({
      kind: "cancelled",
      bookingId: mine.id,
      athleteId: mine.athleteId,
      at: c.cancelledAt,
      dedupeKey: `session-booking.cancelled:${mine.id}`,
    });
    expect(
      (
        await scheduling.cancelSessionBooking(
          { idempotencyKey: idem(), id: mine.id },
          { authData: w.guardian },
        )
      ).status,
    ).toBe("cancelled");
    const after = await scheduling.sessionBookings({ id: session }, { authData: w.owner });
    expect(after.seats).toMatchObject({ booked: 1, left: 1 });
    // The no-op second cancel published nothing.
    expect(published).toHaveBeenCalledTimes(1);
    published.mockRestore();
  });
});

describe("the last seat under concurrency (spec 058 E.12)", () => {
  it("50 runs: two families race for one seat, exactly one wins each time", async () => {
    const race = await oneOff(w, 6, "17:00");
    const [x, y] = [w.u10.athletes[3]!, w.u10.athletes[4]!];
    for (let run = 0; run < 50; run++) {
      await scheduling.setSessionBooking(
        { idempotencyKey: idem(), id: race, bookable: true, capacity: 1 },
        { authData: w.owner },
      );
      const results = await Promise.allSettled(
        [x, y].map((athleteId) =>
          scheduling.bookSession(
            { idempotencyKey: idem(), id: race, athleteId },
            { authData: w.owner },
          ),
        ),
      );
      const won = results.filter((r) => r.status === "fulfilled");
      expect(won, `run ${run}`).toHaveLength(1);
      const lost = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
      expect((lost.reason as { code?: string }).code).toBe("failed_precondition");
      await scheduling.cancelSessionBooking(
        { idempotencyKey: idem(), id: (won[0] as PromiseFulfilledResult<{ id: string }>).value.id },
        { authData: w.owner },
      );
    }
    const s = await scheduling.sessionBookings({ id: race }, { authData: w.owner });
    expect(s.seats.booked).toBe(0);
  }, 120_000); // slow on a standard hosted runner: the default 30 s is not enough
});

describe("session bookings isolation", () => {
  let B: OpsWorld;
  beforeAll(async () => {
    B = await opsWorld("sbkb");
  });

  it("tenant B gets not_found on A's session and booking", async () => {
    const { bookings } = await scheduling.sessionBookings({ id: session }, { authData: w.owner });
    expect(await code(scheduling.sessionBookings({ id: session }, { authData: B.owner }))).toBe(
      "not_found",
    );
    expect(
      await code(
        scheduling.bookSession(
          { idempotencyKey: idem(), id: session, athleteId: w.u10.athletes[2]! },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        scheduling.setSessionBooking(
          { idempotencyKey: idem(), id: session, bookable: false, capacity: null },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        scheduling.cancelSessionBooking(
          { idempotencyKey: idem(), id: bookings[0]!.id },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
  });

  it("E.40: the system lists and cancels future bookings, in their own academy only", async () => {
    await open(null);
    const { bookings } = await scheduling.sessionBookings({ id: session }, { authData: w.owner });
    const live =
      bookings.find((b) => b.status === "booked") ??
      (await scheduling.bookSession(
        { idempotencyKey: idem(), id: session, athleteId: w.u10.athletes[0]! },
        { authData: w.owner },
      ));
    const ids = [live.id];
    const future = (tenantId: string) =>
      scheduling.futureBookingsInternal({ tenantId, bookingIds: ids });
    const cancel = (tenantId: string) =>
      scheduling.cancelBookingsInternal({ tenantId, bookingIds: ids, reason: "Suspended" });
    expect((await future(B.tenantId)).bookingIds).toEqual([]);
    expect((await future(w.tenantId)).bookingIds).toEqual(ids);
    expect((await cancel(B.tenantId)).cancelled).toEqual([]);
    expect((await cancel(w.tenantId)).cancelled).toEqual(ids);
    expect((await cancel(w.tenantId)).cancelled).toEqual([]);
    expect((await future(w.tenantId)).bookingIds).toEqual([]);
  });

  it("RLS fail-closed: session_bookings without withTenant is zero rows; the ORM refuses", async () => {
    const orm = await getOrm();
    const conn = orm.em.fork().getConnection();
    expect((await conn.execute(`SELECT count(*)::int AS n FROM session_bookings`))[0]?.n).toBe(0);
    await expect(orm.em.fork().find(SessionBookingRow, {})).rejects.toThrow(/filter 'tenant'/);
  });
});
