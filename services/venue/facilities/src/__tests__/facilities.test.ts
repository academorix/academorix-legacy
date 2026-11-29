import { beforeAll, describe, expect, it } from "vitest";
import { facilities, scheduling } from "~encore/clients";

import { authAs, grant, idem } from "../../../../lib/testing";
import {
  at,
  dayFromNow,
  oneOff,
  opsWorld,
  type OpsWorld,
} from "../../../../academy/scheduling/src/__tests__/test-world";
import { BookingRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";

/* Ported from the retired fixture adapter's facilities tests, against the real services. */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const PRICING = {
  currency: "AED",
  hourlyMinor: 20_000,
  peakHourlyMinor: 30_000,
  peak: [{ weekdays: [0, 1, 2, 3, 4, 5, 6], from: "17:00", to: "22:00" }],
};

let w: OpsWorld;
let family: ReturnType<typeof authAs>;
beforeAll(async () => {
  w = await opsWorld("fac");
  family = w.guardian;
  // Price the venue: every space under it inherits.
  await facilities.updateFacility(
    { idempotencyKey: idem(), resourceId: w.resources.venue, version: 0, pricing: PRICING },
    { authData: w.owner },
  );
});

const hire = (
  resourceId: string,
  days: number,
  from: string,
  to: string,
  over: Record<string, unknown> = {},
) => ({
  resourceId,
  kind: "hire",
  title: "Birthday kickabout",
  start: at(days, from).toISOString(),
  end: at(days, to).toISOString(),
  headcount: 12,
  customer: { kind: "external", name: "Gulf Corporate League", email: "bookings@gcl.example" },
  ...over,
});

describe("facilities (console)", () => {
  it("lists facilities with inherited hours, pricing and sub-divisions", async () => {
    const list = await facilities.facilities({}, { authData: w.owner });
    const pitch = list.facilities.find((f) => f.resource.id === w.resources.pitch1)!;
    expect(pitch.label).toBe("Sports Park · Pitch 1");
    expect(pitch.depth).toBe(1);
    expect(pitch.pricingFrom).toBe(w.resources.venue);
    expect(pitch.pricing?.hourlyMinor).toBe(20_000);
    expect(pitch.hours).toHaveLength(7);
    const venue = list.facilities.find((f) => f.resource.id === w.resources.venue)!;
    expect(venue.childIds).toContain(w.resources.pitch1);
    expect(list.can).toEqual({ manage: true, book: true });
  });

  it("gates by role: front desk books, can't set up; coaches see nothing", async () => {
    const desk = await facilities.facilities({}, { authData: w.frontDesk });
    expect(desk.can).toEqual({ manage: false, book: true });
    expect(
      await code(
        facilities.updateFacility(
          { idempotencyKey: idem(), resourceId: w.resources.pitch1, version: 0, notes: "x" },
          { authData: w.frontDesk },
        ),
      ),
    ).toBe("permission_denied");
    expect(await code(facilities.facilities({}, { authData: w.coach }))).toBe("permission_denied");
  });

  it("previews a hire with peak / off-peak pricing, then books it", async () => {
    const d = hire(w.resources.pitch2, 2, "16:00", "18:00");
    const p = await facilities.previewFacilityBooking(d, { authData: w.frontDesk });
    expect(p.check.blocked).toBe(false);
    expect(p.quote?.lines.map((l) => [l.band, l.minutes])).toEqual([
      ["off_peak", 60],
      ["peak", 60],
    ]);
    expect(p.quote?.totalMinor).toBe(50_000);
    const b = await facilities.createFacilityBooking(
      { ...d, idempotencyKey: idem(), acknowledgeWarnings: false },
      { authData: w.frontDesk },
    );
    expect(b.status).toBe("confirmed"); // external hirers are billed offline
    expect(b.quote?.totalMinor).toBe(50_000);
    expect(b.label).toBe("Sports Park · Pitch 2");
  });

  it("a member hire waits for payment through commerce; a paid one can't just be cancelled", async () => {
    const b = await facilities.createFacilityBooking(
      {
        ...hire(w.resources.pitch2, 3, "09:00", "10:00", {
          customer: { kind: "member", userId: family.userID },
        }),
        idempotencyKey: idem(),
        acknowledgeWarnings: false,
      },
      { authData: w.owner },
    );
    expect(b.status).toBe("pending_payment");
    await facilities.attachBookingOrder(
      { bookingId: b.id, orderId: "ord_test", orderNumber: "ORD-1001" },
      { authData: w.owner },
    );
    expect(
      (await facilities.confirmBookingPayment({ bookingId: b.id }, { authData: w.owner })).status,
    ).toBe("confirmed");
    expect(
      await code(
        facilities.cancelFacilityBooking(
          { idempotencyKey: idem(), bookingId: b.id, reason: "Rain" },
          { authData: w.owner },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("refuses holds / hires that clash with sessions, blocks or opening hours", async () => {
    const session = await oneOff(w, 4, "17:00", { resourceIds: [w.resources.pitch1] });
    const clash = await facilities.previewFacilityBooking(
      hire(w.resources.pitch1, 4, "17:30", "18:30"),
      {
        authData: w.owner,
      },
    );
    expect(clash.check.blocked).toBe(true);
    expect(clash.check.issues[0]).toMatchObject({ kind: "venue_double_booked", withId: session });
    // Booking the venue whole clashes with a session on a pitch under it.
    const whole = await facilities.previewFacilityBooking(
      hire(w.resources.venue, 4, "17:00", "18:00"),
      {
        authData: w.owner,
      },
    );
    expect(whole.check.blocked).toBe(true);
    const night = await facilities.previewFacilityBooking(
      hire(w.resources.pitch2, 5, "03:00", "04:00"),
      {
        authData: w.owner,
      },
    );
    expect(night.check.issues.map((i) => i.kind)).toContain("closed_hours");
    const hold = { ...hire(w.resources.pitch2, 5, "10:00", "11:00"), kind: "hold" };
    expect(
      await code(
        facilities.createFacilityBooking(
          { ...hold, idempotencyKey: idem(), acknowledgeWarnings: true },
          { authData: w.owner },
        ),
      ),
    ).toBe("invalid_argument"); // a hold is for academy use
    const ok = await facilities.createFacilityBooking(
      {
        ...hold,
        customer: { kind: "internal", label: "Open day" },
        idempotencyKey: idem(),
        acknowledgeWarnings: true,
      },
      { authData: w.owner },
    );
    expect(ok.status).toBe("held");
    expect(
      await code(
        facilities.createFacilityBooking(
          {
            ...hire(w.resources.pitch2, 5, "10:30", "11:30"),
            idempotencyKey: idem(),
            acknowledgeWarnings: true,
          },
          { authData: w.owner },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("sessions can't be dropped onto a hired space (scheduling follows the booking event)", async () => {
    const b = await facilities.createFacilityBooking(
      {
        ...hire(w.resources.pitch2, 6, "08:00", "09:00"),
        idempotencyKey: idem(),
        acknowledgeWarnings: false,
      },
      { authData: w.owner },
    );
    const s = await oneOff(w, 6, "12:00", { resourceIds: [w.resources.pitch1] });
    let blocked = false;
    for (let i = 0; i < 40 && !blocked; i++) {
      const p = await scheduling.previewSessionMove(
        {
          eventId: s,
          start: at(6, "08:15").toISOString(),
          end: at(6, "08:45").toISOString(),
          resourceIds: [w.resources.pitch2],
        },
        { authData: w.owner },
      );
      blocked = p.conflicts.some((c) => c.withSlotId === b.id);
      if (!blocked) await new Promise((r) => setTimeout(r, 100));
    }
    expect(blocked).toBe(true);
  });

  it("maintenance over a live booking needs the booking cancelled with it", async () => {
    const b = await facilities.createFacilityBooking(
      {
        ...hire(w.resources.pitch2, 8, "10:00", "11:00"),
        idempotencyKey: idem(),
        acknowledgeWarnings: false,
      },
      { authData: w.owner },
    );
    const block = {
      resourceId: w.resources.venue,
      kind: "maintenance",
      reason: "Re-turfing",
      start: at(8, "06:00").toISOString(),
      end: at(8, "13:00").toISOString(),
    };
    const dry = await facilities.addFacilityBlock(
      { ...block, idempotencyKey: idem(), dryRun: true },
      { authData: w.owner },
    );
    expect(dry.block).toBeNull();
    expect(dry.clashingBookings.map((x) => x.id)).toEqual([b.id]);
    expect(
      await code(
        facilities.addFacilityBlock({ ...block, idempotencyKey: idem() }, { authData: w.owner }),
      ),
    ).toBe("failed_precondition");
    const done = await facilities.addFacilityBlock(
      { ...block, idempotencyKey: idem(), cancelClashingBookings: true },
      { authData: w.owner },
    );
    expect(done.block?.kind).toBe("maintenance");
    const after = await facilities.facilityBookings(
      { from: at(8, "00:00").toISOString(), to: at(9, "00:00").toISOString() },
      { authData: w.owner },
    );
    expect(after.items.find((x) => x.id === b.id)?.status).toBe("cancelled");
    const blocked = await facilities.previewFacilityBooking(
      hire(w.resources.pitch1, 8, "07:00", "08:00"),
      {
        authData: w.owner,
      },
    );
    expect(blocked.check.issues.map((i) => i.kind)).toContain("blocked");
    await facilities.removeFacilityBlock(
      { idempotencyKey: idem(), blockId: done.block!.id },
      { authData: w.owner },
    );
    const reopened = await facilities.previewFacilityBooking(
      hire(w.resources.pitch1, 8, "07:00", "08:00"),
      {
        authData: w.owner,
      },
    );
    expect(reopened.check.issues.map((i) => i.kind)).not.toContain("blocked");
  });

  it("sub-divides a pitch and keeps optimistic locking on edits", async () => {
    const r = await facilities.subdivideFacility(
      {
        idempotencyKey: idem(),
        resourceId: w.resources.pitch1,
        plan: { kind: "pitch", names: ["Half A", "Half B"], capacityEach: null },
      },
      { authData: w.owner },
    );
    expect(r.facilities.map((f) => f.label)).toEqual(["Pitch 1 · Half A", "Pitch 1 · Half B"]);
    expect(r.facilities[0]!.resource.capacity).toBe(12);
    expect(
      await code(
        facilities.subdivideFacility(
          {
            idempotencyKey: idem(),
            resourceId: w.resources.pitch1,
            plan: { kind: "pitch", names: ["Half A", "Half C"], capacityEach: null },
          },
          { authData: w.owner },
        ),
      ),
    ).toBe("invalid_argument");
    const half = r.facilities[0]!.resource.id;
    const v1 = await facilities.updateFacility(
      { idempotencyKey: idem(), resourceId: half, version: 0, notes: "Floodlit" },
      { authData: w.owner },
    );
    expect(v1.profile.version).toBe(1);
    expect(
      await code(
        facilities.updateFacility(
          { idempotencyKey: idem(), resourceId: half, version: 0, notes: "Stale" },
          { authData: w.owner },
        ),
      ),
    ).toBe("aborted");
    expect(
      await code(
        facilities.updateFacility(
          {
            idempotencyKey: idem(),
            resourceId: half,
            version: 1,
            pricing: { ...PRICING, currency: "USD" },
          },
          { authData: w.owner },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("reports utilisation with hire revenue, and the day board", async () => {
    const u = await facilities.facilityUtilisation(
      { from: dayFromNow(0), to: dayFromNow(10) },
      { authData: w.owner },
    );
    expect(u.totals.hireCount).toBeGreaterThanOrEqual(1);
    expect(u.totals.hireRevenueMinor).toBeGreaterThan(0);
    const day = await facilities.facilityDay({ date: dayFromNow(4) }, { authData: w.owner });
    const pitch1 = day.rows.find((r) => r.facility.resourceId === w.resources.pitch1)!;
    expect(pitch1.items.map((i) => i.kind)).toContain("session");
    expect(pitch1.open.length).toBeGreaterThan(0);
  });
});

describe("public booking (families)", () => {
  it("applies the academy switch and the space's own public rules", async () => {
    expect((await facilities.bookableFacilities({ authData: family })).enabled).toBe(false);
    expect(
      await code(
        facilities.bookFacility(
          {
            idempotencyKey: idem(),
            resourceId: w.resources.pool,
            start: at(2, "10:00").toISOString(),
            end: at(2, "11:00").toISOString(),
            headcount: 2,
          },
          { authData: family },
        ),
      ),
    ).toBe("failed_precondition");
    await facilities.setFacilitySettings(
      { idempotencyKey: idem(), publicBookingEnabled: true },
      { authData: w.owner },
    );
    expect((await facilities.bookableFacilities({ authData: family })).facilities).toEqual([]);
    await facilities.updateFacility(
      {
        idempotencyKey: idem(),
        resourceId: w.resources.pool,
        version: 0,
        publicBooking: {
          enabled: true,
          slotMinutes: 30,
          minMinutes: 60,
          maxMinutes: 120,
          horizonDays: 14,
          cancelHours: 24,
        },
      },
      { authData: w.owner },
    );
    const list = await facilities.bookableFacilities({ authData: family });
    expect(list.facilities.map((f) => f.resourceId)).toEqual([w.resources.pool]);
    const slots = await facilities.facilityAvailability(
      { resourceId: w.resources.pool, date: dayFromNow(3), minutes: 60 },
      { authData: family },
    );
    expect(slots.slots.length).toBeGreaterThan(10);
    expect(slots.slots[0]!.quote.minutes).toBe(60);
    // Too short, and too far ahead.
    expect(
      await code(
        facilities.bookFacility(
          {
            idempotencyKey: idem(),
            resourceId: w.resources.pool,
            start: at(3, "10:00").toISOString(),
            end: at(3, "10:30").toISOString(),
            headcount: 2,
          },
          { authData: family },
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        facilities.bookFacility(
          {
            idempotencyKey: idem(),
            resourceId: w.resources.pool,
            start: at(30, "10:00").toISOString(),
            end: at(30, "11:00").toISOString(),
            headcount: 2,
          },
          { authData: family },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("books as a member hire with an order, and cancels before the cut-off", async () => {
    const b = await facilities.bookFacility(
      {
        idempotencyKey: idem(),
        resourceId: w.resources.pool,
        start: at(5, "10:00").toISOString(),
        end: at(5, "11:00").toISOString(),
        headcount: 3,
      },
      { authData: family },
    );
    expect(b.status).toBe("pending_payment");
    expect(b.customer).toMatchObject({ kind: "member", userId: family.userID });
    expect(b.canCancel).toBe(true);
    const mine = await facilities.myFacilityBookings({ authData: family });
    expect(mine.items.map((x) => x.id)).toContain(b.id);
    expect(
      await code(
        facilities.cancelMyFacilityBooking(
          { idempotencyKey: idem(), bookingId: b.id },
          { authData: w.otherGuardian },
        ),
      ),
    ).toBe("not_found");
    const c = await facilities.cancelMyFacilityBooking(
      { idempotencyKey: idem(), bookingId: b.id },
      { authData: family },
    );
    expect(c.status).toBe("cancelled");
  });

  it("staff without a family can't use the app booking", async () => {
    expect(await code(facilities.bookableFacilities({ authData: w.coach }))).toBe(
      "permission_denied",
    );
  });
});

describe("facilities isolation", () => {
  let B: OpsWorld;
  let bookingA: string;
  beforeAll(async () => {
    B = await opsWorld("facb");
    bookingA = (
      await facilities.createFacilityBooking(
        {
          ...hire(w.resources.pitch2, 9, "10:00", "11:00"),
          idempotencyKey: idem(),
          acknowledgeWarnings: false,
        },
        { authData: w.owner },
      )
    ).id;
  });

  it("list: B sees none of A's facilities or bookings", async () => {
    const list = await facilities.facilities({}, { authData: B.owner });
    expect(list.facilities.map((f) => f.resource.id)).not.toContain(w.resources.pitch2);
    const bookings = await facilities.facilityBookings(
      { from: at(0, "00:00").toISOString(), to: at(20, "00:00").toISOString() },
      { authData: B.owner },
    );
    expect(bookings.items.map((b) => b.id)).not.toContain(bookingA);
  });

  it("get / update / delete: B on A's facility or booking is not_found", async () => {
    expect(
      await code(
        facilities.updateFacility(
          { idempotencyKey: idem(), resourceId: w.resources.pitch2, version: 0, notes: "x" },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        facilities.cancelFacilityBooking(
          { idempotencyKey: idem(), bookingId: bookingA, reason: "x" },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        facilities.previewFacilityBooking(hire(w.resources.pitch2, 9, "12:00", "13:00"), {
          authData: B.owner,
        }),
      ),
    ).toBe("not_found");
  });

  it("a manager of another branch can't cancel A's booking", async () => {
    const outsider = authAs({
      tenantID: w.tenantId,
      grants: [grant("branch_manager", `${w.rootPath}.elsewhere`)],
    });
    expect(
      await code(
        facilities.cancelFacilityBooking(
          { idempotencyKey: idem(), bookingId: bookingA, reason: "x" },
          { authData: outsider },
        ),
      ),
    ).toBe("not_found");
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    for (const t of [
      "facility_profiles",
      "facility_blocks",
      "facility_bookings",
      "facility_settings",
    ])
      expect((await conn.execute(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n, t).toBe(0);
  });

  it("ORM guard: a tenant entity query outside withTenant is refused", async () => {
    await expect((await getOrm()).em.fork().find(BookingRow, {})).rejects.toThrow(
      /filter 'tenant'/,
    );
  });
});
