import { describe, expect, it } from "vitest";

import { localDateOf, zonedWallToUtc, type Id } from "@academorix/domain";
import { isApiError } from "../errors";
import type { FacilityBookingDraft } from "../facilities";
import { createFixtureClient } from "./client";

const NOW = new Date("2026-09-23T13:00:00Z"); // Wed 17:00 in Dubai
const TZ = "Asia/Dubai";
const DAY = 864e5;
const day = (d: number) => localDateOf(new Date(NOW.getTime() + d * DAY), TZ);
const at = (d: number, hhmm: string) => zonedWallToUtc(`${day(d)}T${hhmm}`, TZ).toISOString();
const signedIn = async (email: string) => {
  const c = createFixtureClient({ latencyMs: 0, now: NOW });
  await c.signIn({ email });
  return c;
};
const failure = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? `${e.code}: ${e.message}` : String(e)),
  );
let n = 0;
const key = () => `fk${++n}`;

const PITCH3 = "res_downtown_pitch3" as Id<"resource">;
const PITCH1 = "res_downtown_pitch1" as Id<"resource">;
const HALF_A = "res_downtown_pitch1_ha" as Id<"resource">;
const COURT1 = "res_downtown_court1" as Id<"resource">;

const hire = (over: Partial<FacilityBookingDraft> = {}): FacilityBookingDraft => ({
  resourceId: PITCH3,
  kind: "hire",
  title: "Five-a-side",
  start: at(6, "10:00"), // Tue
  end: at(6, "11:00"),
  headcount: 10,
  customer: { kind: "external", name: "Hawks Old Boys" },
  ...over,
});

describe("facilities (console)", () => {
  it("lists facilities with inherited hours, pricing and sub-divisions", async () => {
    const c = await signedIn("reem@elite.academy");
    const f = await c.facilities();
    expect(f.can).toEqual({ manage: true, book: true });
    const half = f.facilities.find((x) => x.resource.id === HALF_A)!;
    expect(half.resource.parentId).toBe(PITCH1);
    expect(half.pricing?.hourlyMinor).toBe(35_000);
    expect(half.pricingFrom).toBe(PITCH1);
    expect(half.hours[5]).toEqual([{ open: "14:00", close: "22:00" }]);
    expect(f.facilities.some((x) => x.resource.kind === "hall")).toBe(true);
    expect(f.facilities.some((x) => x.resource.kind === "coach")).toBe(false);
  });

  it("gates by role: front desk books, can't set up; coaches see nothing", async () => {
    const hessa = await signedIn("hessa@elite.academy");
    expect((await hessa.facilities()).can).toEqual({ manage: false, book: true });
    expect(
      await failure(
        hessa.updateFacility({ idempotencyKey: key(), resourceId: PITCH3, version: 1, notes: "x" }),
      ),
    ).toMatch(/^permission_denied/);
    const omar = await signedIn("omar@elite.academy");
    expect(await failure(omar.facilities())).toMatch(/^permission_denied/);
  });

  it("previews a hire with peak / off-peak pricing, then books it", async () => {
    const c = await signedIn("hessa@elite.academy");
    // Tue 16:30–18:00 = 30 off-peak + 60 peak
    const draft = hire({ start: at(6, "16:30"), end: at(6, "18:00") });
    const p = await c.previewFacilityBooking(draft);
    expect(p.check.blocked).toBe(false);
    expect(p.quote?.totalMinor).toBe(17_500 + 50_000);
    const b = await c.createFacilityBooking({
      idempotencyKey: key(),
      ...draft,
      acknowledgeWarnings: false,
    });
    expect(b).toMatchObject({ status: "confirmed", kind: "hire", orderId: null, canCancel: true });
    // the same slot is now taken — for the pitch and the whole venue
    const again = await c.previewFacilityBooking(draft);
    expect(again.check.issues[0]).toMatchObject({ kind: "venue_double_booked", withId: b.id });
  });

  it("a member hire is billed through a commerce order; cancelling voids it", async () => {
    const c = await signedIn("reem@elite.academy");
    const b = await c.createFacilityBooking({
      idempotencyKey: key(),
      ...hire({ customer: { kind: "member", userId: "usr_sara" as Id<"user"> } }),
      acknowledgeWarnings: false,
    });
    expect(b.status).toBe("pending_payment");
    expect(b.orderNumber).toMatch(/^ORD-/);
    const orders = await c.adminOrders({ payerUserId: "usr_sara" as Id<"user"> });
    const order = orders.find((o) => o.id === b.orderId)!;
    expect(order.status).toBe("pending_payment");
    expect(order.total.amountMinor).toBeGreaterThan(35_000); // + VAT
    const cancelled = await c.cancelFacilityBooking({
      idempotencyKey: key(),
      bookingId: b.id,
      reason: "Rained off",
    });
    expect(cancelled.status).toBe("cancelled");
    expect((await c.adminOrders()).find((o) => o.id === b.orderId)?.status).toBe("cancelled");
  });

  it("refuses holds / hires that clash with sessions, blocks or opening hours", async () => {
    const c = await signedIn("reem@elite.academy");
    // Friday morning — the venue opens at 14:00
    const friday = [0, 1, 2, 3, 4, 5, 6].find(
      (d) => new Date(`${day(d)}T12:00:00Z`).getUTCDay() === 5,
    )!;
    expect(
      await failure(
        c.createFacilityBooking({
          idempotencyKey: key(),
          ...hire({ start: at(friday, "09:00"), end: at(friday, "10:00") }),
          acknowledgeWarnings: true,
        }),
      ),
    ).toMatch(/^failed_precondition: .*isn't open/);
    // the seeded maintenance on Pitch 2 (day +4, 06:00–13:00)
    const m = await c.previewFacilityBooking(
      hire({
        resourceId: "res_downtown_pitch2" as Id<"resource">,
        start: at(4, "10:00"),
        end: at(4, "11:00"),
      }),
    );
    expect(m.check.issues[0]?.kind).toBe("blocked");
    // a hold for a hirer is refused
    expect(
      await failure(
        c.createFacilityBooking({
          idempotencyKey: key(),
          ...hire({ kind: "hold" }),
          acknowledgeWarnings: true,
        }),
      ),
    ).toMatch(/hold is for academy use/);
  });

  it("sessions can't be dropped onto a hired space (scheduling sees bookings)", async () => {
    const c = await signedIn("reem@elite.academy");
    const b = await c.createFacilityBooking({
      idempotencyKey: key(),
      ...hire({ resourceId: PITCH1, start: at(6, "06:00"), end: at(6, "07:00") }),
      acknowledgeWarnings: false,
    });
    const board = await c.scheduleBoard({ from: at(0, "00:00"), to: at(14, "00:00") });
    const s = board.sessions.find((x) =>
      x.resourceIds.some((r) => r.startsWith("res_downtown_pitch")),
    )!;
    const preview = await c.previewSessionMove({
      eventId: s.eventId,
      start: b.start,
      end: b.end,
      resourceIds: [HALF_A],
    });
    expect(
      preview.conflicts.some((x) => x.kind === "venue_double_booked" && x.withSlotId === b.id),
    ).toBe(true);
  });

  it("maintenance over a live booking needs the booking cancelled with it", async () => {
    const c = await signedIn("reem@elite.academy");
    const b = await c.createFacilityBooking({
      idempotencyKey: key(),
      ...hire(),
      acknowledgeWarnings: false,
    });
    const block = {
      resourceId: PITCH3,
      kind: "maintenance" as const,
      reason: "Line marking",
      start: at(6, "09:00"),
      end: at(6, "12:00"),
    };
    const dry = await c.addFacilityBlock({ idempotencyKey: key(), ...block, dryRun: true });
    expect(dry.block).toBeNull();
    expect(dry.clashingBookings.map((x) => x.id)).toEqual([b.id]);
    expect(await failure(c.addFacilityBlock({ idempotencyKey: key(), ...block }))).toMatch(
      /^failed_precondition: 1 booking clash/,
    );
    const r = await c.addFacilityBlock({
      idempotencyKey: key(),
      ...block,
      cancelClashingBookings: true,
    });
    expect(r.block?.kind).toBe("maintenance");
    const list = await c.facilityBookings({
      from: at(6, "00:00"),
      to: at(7, "00:00"),
      resourceId: PITCH3,
    });
    expect(list.find((x) => x.id === b.id)?.status).toBe("cancelled");
    await c.removeFacilityBlock({ idempotencyKey: key(), blockId: r.block!.id });
    expect((await c.previewFacilityBooking(hire())).check.blocked).toBe(false);
  });

  it("sub-divides a court and keeps optimistic locking on edits", async () => {
    const c = await signedIn("reem@elite.academy");
    const parts = await c.subdivideFacility({
      idempotencyKey: key(),
      resourceId: COURT1,
      plan: { kind: "court", names: ["Court 1A", "Court 1B"], capacityEach: null },
    });
    expect(parts.map((p) => [p.resource.name, p.resource.parentId, p.resource.capacity])).toEqual([
      ["Court 1A", COURT1, 4],
      ["Court 1B", COURT1, 4],
    ]);
    // the new parts are schedule resources too
    const board = await c.scheduleBoard({ from: at(0, "00:00"), to: at(1, "00:00") });
    expect(board.resources.some((r) => r.name === "Court 1A")).toBe(true);
    const f = (await c.facilities()).facilities.find((x) => x.resource.id === COURT1)!;
    await c.updateFacility({
      idempotencyKey: key(),
      resourceId: COURT1,
      version: f.profile.version,
      notes: "Clay",
    });
    expect(
      await failure(
        c.updateFacility({
          idempotencyKey: key(),
          resourceId: COURT1,
          version: f.profile.version,
          notes: "Grass",
        }),
      ),
    ).toMatch(/^aborted/);
    expect(
      await failure(
        c.updateFacility({
          idempotencyKey: key(),
          resourceId: COURT1,
          version: f.profile.version + 1,
          pricing: { currency: "SAR", hourlyMinor: 1, peakHourlyMinor: null, peak: [] },
        }),
      ),
    ).toMatch(/bills in AED/);
  });

  it("reports utilisation with hire revenue", async () => {
    const c = await signedIn("reem@elite.academy");
    const u = await c.facilityUtilisation({ from: day(0), to: day(6) });
    const p3 = u.rows.find((r) => r.resourceId === PITCH3)!;
    expect(p3.hireCount).toBe(1); // the seeded league night
    expect(p3.hireRevenueMinor).toBe(52_500);
    expect(p3.utilisation).toBeGreaterThan(0);
    expect(u.totals.hireRevenueMinor).toBe(u.revenue.reduce((s, r) => s + r.amountMinor, 0));
    expect(await failure(c.facilityUtilisation({ from: day(0), to: day(200) }))).toMatch(
      /3 months/,
    );
  });

  it("the day board shows sessions, bookings and blocks per space", async () => {
    const c = await signedIn("reem@elite.academy");
    const d = await c.facilityDay({ date: day(4) });
    const pitch2 = d.rows.find((r) => r.facility.resourceId === "res_downtown_pitch2")!;
    expect(pitch2.items.some((i) => i.kind === "maintenance")).toBe(true);
    expect(pitch2.open.length).toBeGreaterThan(0);
  });
});

describe("public booking (families)", () => {
  it("lists only spaces opted in, with free slots and quotes", async () => {
    const sara = await signedIn("sara@elite.academy");
    const list = await sara.bookableFacilities();
    expect(list.enabled).toBe(true);
    expect(list.facilities.map((f) => f.resourceId)).toContain(PITCH3);
    expect(list.facilities.map((f) => f.resourceId)).not.toContain(PITCH1);
    const slots = await sara.facilityAvailability({
      resourceId: COURT1,
      date: day(6),
      minutes: 60,
    });
    expect(slots.length).toBeGreaterThan(5);
    expect(slots[0]!.quote.totalMinor).toBeGreaterThan(0);
  });

  it("books a court as a member hire with an order, and cancels before the cut-off", async () => {
    const sara = await signedIn("sara@elite.academy");
    const [slot] = await sara.facilityAvailability({
      resourceId: COURT1,
      date: day(6),
      minutes: 60,
    });
    const b = await sara.bookFacility({
      idempotencyKey: key(),
      resourceId: COURT1,
      start: slot!.start,
      end: slot!.end,
      headcount: 2,
    });
    expect(b).toMatchObject({ status: "pending_payment", source: "family", canCancel: true });
    expect(b.orderId).toBeTruthy();
    expect((await sara.myFacilityBookings()).map((x) => x.id)).toContain(b.id);
    // someone else can't take the same slot
    expect(
      await failure(
        sara.bookFacility({
          idempotencyKey: key(),
          resourceId: COURT1,
          start: slot!.start,
          end: slot!.end,
          headcount: 2,
        }),
      ),
    ).toMatch(/^failed_precondition/);
    expect(
      (await sara.cancelMyFacilityBooking({ idempotencyKey: key(), bookingId: b.id })).status,
    ).toBe("cancelled");
  });

  it("applies the public rules and the academy switch", async () => {
    const sara = await signedIn("sara@elite.academy");
    expect(
      await failure(
        sara.bookFacility({
          idempotencyKey: key(),
          resourceId: PITCH1,
          start: at(6, "10:00"),
          end: at(6, "11:00"),
          headcount: 4,
        }),
      ),
    ).toMatch(/can't be booked in the app/);
    expect(
      await failure(
        sara.bookFacility({
          idempotencyKey: key(),
          resourceId: COURT1,
          start: at(6, "10:00"),
          end: at(6, "14:00"),
          headcount: 4,
        }),
      ),
    ).toMatch(/between 60 and 120/);
    const reem = createFixtureClient({ latencyMs: 0, now: NOW });
    await reem.signIn({ email: "reem@elite.academy" });
    await reem.setFacilitySettings({ idempotencyKey: key(), publicBookingEnabled: false });
    await reem.signIn({ email: "sara@elite.academy" });
    expect(await reem.bookableFacilities()).toEqual({ enabled: false, facilities: [] });
  });

  it("staff without a family can't use the app booking", async () => {
    const hessa = await signedIn("hessa@elite.academy");
    expect(await failure(hessa.bookableFacilities())).toMatch(/^permission_denied/);
  });
});
