import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { facilities } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { authAs, idem } from "../../../../lib/testing";
import {
  at,
  dayFromNow,
  opsWorld,
  type OpsWorld,
} from "../../../../academy/scheduling/src/__tests__/test-world";

/*
 * V3: what a conversion of this service to a declaration (service.declaration.ts, queries) must
 * not change, pinned on the hand-written endpoints BEFORE the move and run again after it. For
 * the 5 declarable reads (facilityDay, facilityUtilisation, bookableFacilities,
 * facilityAvailability, myFacilityBookings):
 *   - who is refused, with which code, and that the refusal comes before the date / range checks;
 *   - the member rule (`facilities.book_public`) stays in the app reads' bodies: staff without a
 *     family are refused; myFacilityBookings keeps answering any academy member with their own;
 *   - the academy switch and the space's public rules (empty answers, not_found);
 *   - each answer's shape (the top-level keys).
 * Volatile fields (ids, times) are never compared across runs.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const keys = (o: object) => Object.keys(o).sort();

const PRICING = {
  currency: "AED",
  hourlyMinor: 20_000,
  peakHourlyMinor: 30_000,
  peak: [{ weekdays: [0, 1, 2, 3, 4, 5, 6], from: "17:00", to: "22:00" }],
};

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("facdecl");
  await facilities.updateFacility(
    { idempotencyKey: idem(), resourceId: w.resources.venue, version: 0, pricing: PRICING },
    { authData: w.owner },
  );
});

describe("console reads (facilities.view)", () => {
  it("facilityDay: a family and a coach are refused before the date is checked", async () => {
    const date = dayFromNow(2);
    for (const who of [w.guardian, w.coach]) {
      expect(await code(facilities.facilityDay({ date }, { authData: who }))).toBe(
        "permission_denied",
      );
      expect(await code(facilities.facilityDay({ date: "02-03-2031" }, { authData: who }))).toBe(
        "permission_denied",
      );
    }
    expect(await code(facilities.facilityDay({ date: "02-03-2031" }, { authData: w.owner }))).toBe(
      "invalid_argument",
    );
  });

  it("facilityDay: the answer's shape for the owner and the front desk", async () => {
    const date = dayFromNow(2);
    for (const who of [w.owner, w.frontDesk]) {
      const day = await facilities.facilityDay({ date }, { authData: who });
      expect(keys(day)).toEqual(["date", "rows", "timeZone"]);
      expect(day.date).toBe(date);
      expect(day.timeZone).toBe("Asia/Dubai");
      const pitch = day.rows.find((r) => r.facility.resourceId === w.resources.pitch1)!;
      expect(keys(pitch)).toEqual(["facility", "items", "open"]);
      expect(keys(pitch.facility)).toEqual(["depth", "kind", "label", "resourceId"]);
      expect(pitch.facility.label).toBe("Sports Park · Pitch 1");
      expect(pitch.facility.depth).toBe(1);
    }
    const none = await facilities.facilityDay(
      { date, branchScopeId: newPublicId("scope") },
      { authData: w.owner },
    );
    expect(none.rows).toEqual([]);
  });

  it("facilityUtilisation: a family and a coach are refused before the range is checked", async () => {
    const ok = { from: dayFromNow(0), to: dayFromNow(10) };
    const backwards = { from: dayFromNow(10), to: dayFromNow(0) };
    for (const who of [w.guardian, w.coach]) {
      expect(await code(facilities.facilityUtilisation(ok, { authData: who }))).toBe(
        "permission_denied",
      );
      expect(await code(facilities.facilityUtilisation(backwards, { authData: who }))).toBe(
        "permission_denied",
      );
    }
    expect(await code(facilities.facilityUtilisation(backwards, { authData: w.owner }))).toBe(
      "invalid_argument",
    );
    expect(
      await code(
        facilities.facilityUtilisation(
          { from: dayFromNow(0), to: dayFromNow(100) },
          { authData: w.owner },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("facilityUtilisation: the answer's shape for the owner and the front desk", async () => {
    const range = { from: dayFromNow(0), to: dayFromNow(10) };
    for (const who of [w.owner, w.frontDesk]) {
      const u = await facilities.facilityUtilisation(range, { authData: who });
      expect(keys(u)).toEqual(["from", "rows", "to", "totals"]);
      expect(u.from).toBe(range.from);
      expect(u.to).toBe(range.to);
      expect(keys(u.totals)).toEqual(
        ["availableMinutes", "hireCount", "hireRevenueMinor", "usedMinutes", "utilisation"].sort(),
      );
      const pitch = u.rows.find((r) => r.resourceId === w.resources.pitch1)!;
      expect(keys(pitch)).toEqual(
        [
          "availableMinutes",
          "hireCount",
          "hireRevenueMinor",
          "name",
          "resourceId",
          "usedMinutes",
          "utilisation",
        ].sort(),
      );
    }
  });
});

describe("app reads (the member rule stays in the body)", () => {
  const availability = (who: AuthData, resourceId: string, date = dayFromNow(3)) =>
    facilities.facilityAvailability({ resourceId, date, minutes: 60 }, { authData: who });

  it("staff without a family are refused, before the date is checked", async () => {
    for (const who of [w.coach, w.frontDesk]) {
      expect(await code(facilities.bookableFacilities({ authData: who }))).toBe(
        "permission_denied",
      );
      expect(await code(availability(who, w.resources.pool))).toBe("permission_denied");
      expect(await code(availability(who, w.resources.pool, "03-2031"))).toBe("permission_denied");
    }
    expect(await code(availability(w.guardian, w.resources.pool, "03-2031"))).toBe(
      "invalid_argument",
    );
  });

  it("the academy switch off: nothing bookable and no slots", async () => {
    expect(await facilities.bookableFacilities({ authData: w.guardian })).toEqual({
      enabled: false,
      facilities: [],
    });
    expect(await availability(w.guardian, w.resources.pool)).toEqual({ slots: [] });
  });

  it("switch on: only spaces opted in; an unknown or closed space is not_found", async () => {
    await facilities.setFacilitySettings(
      { idempotencyKey: idem(), publicBookingEnabled: true },
      { authData: w.owner },
    );
    expect(await facilities.bookableFacilities({ authData: w.guardian })).toEqual({
      enabled: true,
      facilities: [],
    });
    expect(await code(availability(w.guardian, w.resources.pool))).toBe("not_found");
    expect(await code(availability(w.guardian, newPublicId("resource")))).toBe("not_found");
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
    for (const who of [w.guardian, w.otherGuardian]) {
      const list = await facilities.bookableFacilities({ authData: who });
      expect(keys(list)).toEqual(["enabled", "facilities"]);
      expect(list.enabled).toBe(true);
      expect(list.facilities.map((f) => f.resourceId)).toEqual([w.resources.pool]);
      expect(keys(list.facilities[0]!)).toEqual(
        [
          "branchName",
          "kind",
          "label",
          "name",
          "pricing",
          "resourceId",
          "rules",
          "timeZone",
        ].sort(),
      );
      expect(list.facilities[0]!.timeZone).toBe("Asia/Dubai");
    }
    const slots = await availability(w.guardian, w.resources.pool);
    expect(keys(slots)).toEqual(["slots"]);
    expect(slots.slots.length).toBeGreaterThan(10);
    expect(keys(slots.slots[0]!)).toEqual(["end", "quote", "start"]);
    expect(slots.slots[0]!.quote.minutes).toBe(60);
    expect(Date.parse(slots.slots[0]!.end) - Date.parse(slots.slots[0]!.start)).toBe(3_600_000);
    expect(await code(availability(w.guardian, w.resources.pitch1))).toBe("not_found");
  });

  it("myFacilityBookings: the caller's own hires only; any academy member gets an answer", async () => {
    const b = await facilities.createFacilityBooking(
      {
        resourceId: w.resources.pitch2,
        kind: "hire",
        title: "Order hire",
        start: at(4, "09:00").toISOString(),
        end: at(4, "10:00").toISOString(),
        headcount: 6,
        customer: { kind: "member", userId: w.guardian.userID },
        idempotencyKey: idem(),
        acknowledgeWarnings: false,
      },
      { authData: w.owner },
    );
    const mine = await facilities.myFacilityBookings({ authData: w.guardian });
    expect(keys(mine)).toEqual(["items"]);
    expect(mine.items.map((x) => x.id)).toEqual([b.id]);
    expect(mine.items[0]!.customer).toMatchObject({ kind: "member", userId: w.guardian.userID });
    expect(keys(mine.items[0]!)).toEqual(keys(b));
    expect(await facilities.myFacilityBookings({ authData: w.otherGuardian })).toEqual({
      items: [],
    });
    expect(await facilities.myFacilityBookings({ authData: w.coach })).toEqual({ items: [] });
    const noAcademy = authAs({ tenantID: null, name: "Nobody Here" });
    expect(await code(facilities.myFacilityBookings({ authData: noAcademy }))).toBe(
      "failed_precondition",
    );
  });
});
