import { describe, expect, it } from "vitest";

import {
  carryoverGrant,
  dunningUnitsEffect,
  expiredOffers,
  freezeUnits,
  makeUpGrant,
  nextWaitlistOffers,
  planChangeTiming,
  suggestInjuryPause,
  upgradeAllowanceUnits,
  type SessionWaitlistEntry,
  trialSessionsFor,
} from "./entitlement-lifecycle";

const policy = { academyCancel: "make_up" as const, excusedMakeUp: false, creditExpiryDays: 90 };
const ctx = { eventId: "evt_1", athleteId: "ath_1", today: "2026-10-01" };

describe("E.36 make-up lots", () => {
  it("grants one unit on an academy cancel when the policy says make-up, keyed per athlete + session", () => {
    expect(makeUpGrant("academy_cancel", ctx, policy)).toEqual({
      source: "make_up",
      units: 1,
      expiresOn: "2026-12-30",
      key: "make_up:ath_1:evt_1",
    });
  });
  it("grants nothing when the policy releases or refunds, or excused make-up is off", () => {
    expect(makeUpGrant("academy_cancel", ctx, { ...policy, academyCancel: "release" })).toBeNull();
    expect(makeUpGrant("academy_cancel", ctx, { ...policy, academyCancel: "refund" })).toBeNull();
    expect(makeUpGrant("excused", ctx, policy)).toBeNull();
    expect(makeUpGrant("excused", ctx, { ...policy, excusedMakeUp: true })?.units).toBe(1);
  });
});

describe("E.37 freeze / injury pause", () => {
  it("extends live lots by the freeze days and releases reservations inside the window", () => {
    const r = freezeUnits({
      from: "2026-10-10",
      until: "2026-10-16",
      lots: [
        { grantId: "g_live", expiresOn: "2026-10-31" },
        { grantId: "g_gone", expiresOn: "2026-10-09" },
        { grantId: "g_none", expiresOn: null },
      ],
      reservations: [
        { bookingId: "b_in", startsAt: "2026-10-12T16:00:00.000Z" },
        { bookingId: "b_edge", startsAt: "2026-10-16T08:00:00.000Z" },
        { bookingId: "b_out", startsAt: "2026-10-17T08:00:00.000Z" },
      ],
    });
    expect(r.days).toBe(7);
    expect(r.extend).toEqual([{ grantId: "g_live", expiresOn: "2026-11-07" }]);
    expect(r.release).toEqual(["b_in", "b_edge"]);
  });
  it("does nothing for an inverted window", () => {
    expect(
      freezeUnits({ from: "2026-10-10", until: "2026-10-01", lots: [], reservations: [] }).days,
    ).toBe(0);
  });
  it("suggests a pause only from the status word, never twice", () => {
    expect(suggestInjuryPause("injured", false)).toBe(true);
    expect(suggestInjuryPause("injured", true)).toBe(false);
    expect(suggestInjuryPause("cleared", false)).toBe(false);
    expect(suggestInjuryPause("available", false)).toBe(false);
  });
});

describe("E.38 plan changes and carryover", () => {
  it("upgrades now, downgrades next cycle", () => {
    expect(
      planChangeTiming({ priceMinor: 400_00, units: 8 }, { priceMinor: 500_00, units: 12 }),
    ).toBe("now");
    expect(
      planChangeTiming({ priceMinor: 400_00, units: 8 }, { priceMinor: 400_00, units: 10 }),
    ).toBe("now");
    expect(
      planChangeTiming({ priceMinor: 500_00, units: 12 }, { priceMinor: 400_00, units: 8 }),
    ).toBe("next_cycle");
    expect(
      planChangeTiming({ priceMinor: 400_00, units: 8 }, { priceMinor: 400_00, units: 8 }),
    ).toBe("next_cycle");
  });
  it("pro-rates the extra allowance over the days left, half-up", () => {
    const base = { fromUnits: 8, toUnits: 12, periodStart: "2026-10-01", periodEnd: "2026-10-30" };
    expect(upgradeAllowanceUnits({ ...base, today: "2026-10-01" })).toBe(4);
    expect(upgradeAllowanceUnits({ ...base, today: "2026-10-16" })).toBe(2);
    expect(upgradeAllowanceUnits({ ...base, today: "2026-10-30" })).toBe(0);
    expect(upgradeAllowanceUnits({ ...base, today: "2026-11-05" })).toBe(0);
    expect(upgradeAllowanceUnits({ ...base, toUnits: 4, today: "2026-10-01" })).toBe(0);
  });
  it("caps carryover and skips it when off", () => {
    const base = {
      membershipId: "mem_1",
      nextPeriodStart: "2026-11-01",
      nextPeriodEnd: "2026-11-30",
    };
    expect(carryoverGrant({ ...base, unusedUnits: 5, carryoverMax: 2 })).toEqual({
      source: "carryover",
      units: 2,
      expiresOn: "2026-11-30",
      key: "carryover:mem_1:2026-11-01",
    });
    expect(carryoverGrant({ ...base, unusedUnits: 1, carryoverMax: 2 })?.units).toBe(1);
    expect(carryoverGrant({ ...base, unusedUnits: 5, carryoverMax: 0 })).toBeNull();
    expect(carryoverGrant({ ...base, unusedUnits: 0, carryoverMax: 2 })).toBeNull();
  });
});

describe("E.39 waitlists", () => {
  const now = "2026-10-01T10:00:00.000Z";
  const e = (
    id: string,
    joinedAt: string,
    status: SessionWaitlistEntry["status"],
    offerExpiresAt: string | null = null,
  ): SessionWaitlistEntry => ({
    id,
    athleteId: `ath_${id}`,
    joinedAt,
    status,
    offerExpiresAt,
  });
  const entries = [
    e("c", "2026-09-03T00:00:00.000Z", "waiting"),
    e("a", "2026-09-01T00:00:00.000Z", "offered", "2026-10-01T09:59:00.000Z"),
    e("b", "2026-09-02T00:00:00.000Z", "waiting"),
    e("d", "2026-09-04T00:00:00.000Z", "offered", "2026-10-01T11:00:00.000Z"),
  ];
  it("expires lapsed offers", () => {
    expect(expiredOffers(entries, now)).toEqual(["a"]);
  });
  it("offers free seats first come, first served, net of live offers", () => {
    expect(nextWaitlistOffers({ entries, freeSeats: 2, now, offerMinutes: 120 })).toEqual([
      { id: "b", offerExpiresAt: "2026-10-01T12:00:00.000Z" },
    ]);
    expect(nextWaitlistOffers({ entries, freeSeats: 1, now, offerMinutes: 120 })).toEqual([]);
    expect(
      nextWaitlistOffers({ entries, freeSeats: 5, now, offerMinutes: 60 }).map((o) => o.id),
    ).toEqual(["b", "c"]);
  });
});

describe("E.40 dunning and units", () => {
  it("keeps units usable through grace and blocks + releases on suspension", () => {
    for (const s of ["current", "reminding", "retrying", "final_notice"] as const)
      expect(dunningUnitsEffect(s)).toEqual({ canReserve: true, releaseFutureReservations: false });
    expect(dunningUnitsEffect("suspended")).toEqual({
      canReserve: false,
      releaseFutureReservations: true,
    });
  });
});

describe("billing day 1: free trial sessions per programme", () => {
  it("the most specific programme wins, else the default; anything odd reads as no trial", () => {
    const s = {
      default: 1,
      programmes: { "acad.dubai": 2, "acad.dubai.u10": 3, "acad.riyadh": 0 },
    };
    expect(trialSessionsFor(s, "acad.dubai.u10")).toBe(3);
    expect(trialSessionsFor(s, "acad.dubai.u12")).toBe(2);
    expect(trialSessionsFor(s, "acad.riyadh.u10")).toBe(0);
    expect(trialSessionsFor(s, "acad.abudhabi")).toBe(1);
    expect(trialSessionsFor(null, "acad")).toBe(0);
    expect(trialSessionsFor({ default: 99, programmes: {} }, "acad")).toBe(0);
  });
});
