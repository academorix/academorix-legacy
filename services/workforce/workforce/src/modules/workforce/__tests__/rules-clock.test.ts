import { describe, expect, it } from "vitest";

import { haversineMeters, type GeoPoint } from "../functions/rules.function";
import {
  CLOCK_WORDS,
  PHONE_FUTURE_SKEW_MS,
  PHONE_MAX_AGE_MS,
  PHONE_OFFLINE_AFTER_MS,
  cleanReason,
  consistencyFlags,
  decidePhoneClock,
  manualTimeVerdict,
  orderFlags,
  phoneTimeVerdict,
  pickShift,
  placeVerdict,
  timingFlags,
  type ClockShift,
  type ClockTimes,
  type PhoneClockInput,
} from "../functions/rules-clock.function";

/* The pure clock rules (W6): place verdict, flags, offline marker, shift choice, manager entry. */

const MIN = 60_000;
const NOW = new Date("2026-11-19T08:00:00.000Z");
const at = (minutes: number) => new Date(NOW.getTime() + minutes * MIN);

const PIN: GeoPoint = { lat: 25.2048, lng: 55.2708 };
/** A point `metres` due north of the pin (one degree of latitude is about 111,195 m). */
const north = (metres: number): GeoPoint => ({
  lat: PIN.lat + metres / 111_195,
  lng: PIN.lng,
});

const TIMES: ClockTimes = { graceMinutes: 15, earlyMinutes: 30, placeRadiusMeters: 150 };

const shift = (over: Partial<ClockShift> = {}): ClockShift => ({
  id: "wsh_a",
  startsAt: at(0),
  endsAt: at(480),
  offSite: false,
  remoteAllowed: false,
  ...over,
});

const phone = (over: Partial<PhoneClockInput> = {}): PhoneClockInput => ({
  kind: "in",
  now: NOW,
  phoneSeenAt: null,
  point: PIN,
  accuracyM: 10,
  pin: PIN,
  shift: shift(),
  lastKind: null,
  times: TIMES,
  ...over,
});

describe("placeVerdict", () => {
  it("is at the venue inside the radius, with a whole-metre distance", () => {
    const v = placeVerdict({ pin: PIN, point: north(100), accuracyM: 8, radiusMeters: 150 });
    expect(v.atVenue).toBe(true);
    expect(Number.isInteger(v.distanceM)).toBe(true);
    expect(v.distanceM).toBeGreaterThan(95);
    expect(v.distanceM).toBeLessThan(105);
    expect(v.flags).toEqual([]);
  });

  it("is not at the venue outside the radius", () => {
    const v = placeVerdict({ pin: PIN, point: north(400), accuracyM: 8, radiusMeters: 150 });
    expect(v.atVenue).toBe(false);
    expect(v.distanceM).toBeGreaterThan(390);
  });

  it("counts exactly the radius as at the venue", () => {
    const point = north(120);
    const d = Math.round(haversineMeters(PIN, point));
    expect(placeVerdict({ pin: PIN, point, accuracyM: 5, radiusMeters: d }).atVenue).toBe(true);
    expect(placeVerdict({ pin: PIN, point, accuracyM: 5, radiusMeters: d - 1 }).atVenue).toBe(
      false,
    );
  });

  it("a huge accuracy cannot hide a phone that is out of reach even at its best case", () => {
    const v = placeVerdict({ pin: PIN, point: north(5000), accuracyM: 1000, radiusMeters: 150 });
    expect(v.atVenue).toBe(false);
    expect(v.flags).toEqual([]);
  });

  it("an accuracy circle wider than the place radius is unknown, not a no", () => {
    const v = placeVerdict({ pin: PIN, point: north(400), accuracyM: 300, radiusMeters: 150 });
    expect(v.atVenue).toBeNull();
    expect(v.flags).toEqual(["weak_location"]);
    expect(v.distanceM).not.toBeNull();
  });

  it("no pin is unknown with no_venue_pin; no reading is unknown with weak_location", () => {
    expect(placeVerdict({ pin: null, point: PIN, accuracyM: 5, radiusMeters: 150 })).toEqual({
      atVenue: null,
      distanceM: null,
      flags: ["no_venue_pin"],
    });
    expect(placeVerdict({ pin: PIN, point: null, accuracyM: null, radiusMeters: 150 })).toEqual({
      atVenue: null,
      distanceM: null,
      flags: ["weak_location"],
    });
  });

  it("an absent accuracy is not held against the person", () => {
    expect(placeVerdict({ pin: PIN, point: PIN, accuracyM: null, radiusMeters: 150 }).atVenue).toBe(
      true,
    );
  });

  it("returns nothing that carries a coordinate", () => {
    const v = placeVerdict({ pin: PIN, point: north(40), accuracyM: 5, radiusMeters: 150 });
    expect(Object.keys(v).sort()).toEqual(["atVenue", "distanceM", "flags"]);
    expect(JSON.stringify(v)).not.toContain(String(PIN.lat));
  });
});

describe("phoneTimeVerdict", () => {
  it("accepts no phone time and a fresh one", () => {
    expect(phoneTimeVerdict(null, NOW)).toEqual({ ok: true, recordedOffline: false });
    expect(phoneTimeVerdict(at(-1), NOW)).toEqual({ ok: true, recordedOffline: false });
    expect(phoneTimeVerdict(new Date(NOW.getTime() - PHONE_OFFLINE_AFTER_MS), NOW)).toEqual({
      ok: true,
      recordedOffline: false,
    });
  });

  it("older than two minutes is offline", () => {
    expect(phoneTimeVerdict(new Date(NOW.getTime() - PHONE_OFFLINE_AFTER_MS - 1), NOW)).toEqual({
      ok: true,
      recordedOffline: true,
    });
    expect(phoneTimeVerdict(at(-90), NOW)).toEqual({ ok: true, recordedOffline: true });
  });

  it("refuses a time more than 5 minutes ahead or older than 7 days", () => {
    expect(phoneTimeVerdict(new Date(NOW.getTime() + PHONE_FUTURE_SKEW_MS), NOW).ok).toBe(true);
    expect(phoneTimeVerdict(new Date(NOW.getTime() + PHONE_FUTURE_SKEW_MS + 1), NOW)).toEqual({
      ok: false,
      why: "future",
    });
    expect(phoneTimeVerdict(new Date(NOW.getTime() - PHONE_MAX_AGE_MS), NOW).ok).toBe(true);
    expect(phoneTimeVerdict(new Date(NOW.getTime() - PHONE_MAX_AGE_MS - 1), NOW)).toEqual({
      ok: false,
      why: "too_old",
    });
  });
});

describe("manager entries", () => {
  it("a time is not in the future (a minute of skew) and not older than 31 days", () => {
    expect(manualTimeVerdict(at(-5), NOW)).toBe("ok");
    expect(manualTimeVerdict(at(1), NOW)).toBe("ok");
    expect(manualTimeVerdict(at(2), NOW)).toBe("future");
    expect(manualTimeVerdict(at(-31 * 24 * 60), NOW)).toBe("ok");
    expect(manualTimeVerdict(at(-31 * 24 * 60 - 1), NOW)).toBe("too_old");
  });

  it("a reason is 10 to 500 characters once trimmed", () => {
    expect(cleanReason(undefined)).toEqual({ ok: false, why: "required" });
    expect(cleanReason("   short   ")).toEqual({ ok: false, why: "required" });
    expect(cleanReason(42)).toEqual({ ok: false, why: "required" });
    expect(cleanReason("  Phone died on site  ")).toEqual({
      ok: true,
      reason: "Phone died on site",
    });
    expect(cleanReason("x".repeat(10)).ok).toBe(true);
    expect(cleanReason("x".repeat(500)).ok).toBe(true);
    expect(cleanReason("x".repeat(501))).toEqual({ ok: false, why: "too_long" });
  });
});

describe("timingFlags", () => {
  it("late only after the grace minutes, early only before the early window", () => {
    const s = shift();
    expect(timingFlags("in", at(15), s, TIMES)).toEqual([]);
    expect(timingFlags("in", at(16), s, TIMES)).toEqual(["late"]);
    expect(timingFlags("in", at(-30), s, TIMES)).toEqual([]);
    expect(timingFlags("in", at(-31), s, TIMES)).toEqual(["early"]);
  });

  it("a clock-out is never timed, even after the shift's end", () => {
    expect(timingFlags("out", at(600), shift(), TIMES)).toEqual([]);
    expect(timingFlags("out", at(-120), shift(), TIMES)).toEqual([]);
  });

  it("follows the settings", () => {
    const strict: ClockTimes = { ...TIMES, graceMinutes: 0, earlyMinutes: 0 };
    expect(timingFlags("in", at(1), shift(), strict)).toEqual(["late"]);
    expect(timingFlags("in", at(-1), shift(), strict)).toEqual(["early"]);
  });
});

describe("consistencyFlags", () => {
  it("an in after an open in is duplicate_in; an out with no open in is no_open_in", () => {
    expect(consistencyFlags("in", "in")).toEqual(["duplicate_in"]);
    expect(consistencyFlags("in", "out")).toEqual([]);
    expect(consistencyFlags("in", null)).toEqual([]);
    expect(consistencyFlags("out", "in")).toEqual([]);
    expect(consistencyFlags("out", "out")).toEqual(["no_open_in"]);
    expect(consistencyFlags("out", null)).toEqual(["no_open_in"]);
  });
});

describe("pickShift", () => {
  const a = { id: "wsh_a", startsAt: at(0), endsAt: at(240) };
  const b = { id: "wsh_b", startsAt: at(300), endsAt: at(540) };

  it("none in the window is null; one is the answer", () => {
    expect(pickShift([], at(0), TIMES)).toBeNull();
    expect(pickShift([b], at(0), TIMES)).toBeNull();
    expect(pickShift([a, b], at(10), TIMES)?.id).toBe("wsh_a");
  });

  it("the window runs from start - early to end + grace", () => {
    expect(pickShift([a], at(-30), TIMES)?.id).toBe("wsh_a");
    expect(pickShift([a], at(-31), TIMES)).toBeNull();
    expect(pickShift([a], at(255), TIMES)?.id).toBe("wsh_a");
    expect(pickShift([a], at(256), TIMES)).toBeNull();
  });

  it("with two in the window takes the preferred one, else the nearest start", () => {
    const x = { id: "wsh_x", startsAt: at(0), endsAt: at(300) };
    const y = { id: "wsh_y", startsAt: at(290), endsAt: at(500) };
    expect(pickShift([x, y], at(285), TIMES, "wsh_x")?.id).toBe("wsh_x");
    expect(pickShift([x, y], at(285), TIMES)?.id).toBe("wsh_y");
    expect(pickShift([y, x], at(5), TIMES)?.id).toBe("wsh_x");
  });
});

describe("orderFlags", () => {
  it("keeps the closed-list order and drops repeats", () => {
    expect(orderFlags(["late", "offline", "late", "manual", "weak_location"])).toEqual([
      "offline",
      "late",
      "manual",
      "weak_location",
    ]);
    expect(CLOCK_WORDS).toEqual(
      expect.arrayContaining(["duplicate_in", "no_open_in", "weak_location"]),
    );
  });
});

describe("decidePhoneClock", () => {
  it("an on-time clock-in at the venue records yes and no flags", () => {
    const d = decidePhoneClock(phone({ point: north(30), now: at(2) }));
    expect(d.refused).toBeNull();
    expect(d.atVenue).toBe(true);
    expect(d.flags).toEqual([]);
    expect(d.recordedOffline).toBe(false);
  });

  it("refuses an own-phone event away from the venue", () => {
    const d = decidePhoneClock(phone({ point: north(900) }));
    expect(d.refused).toBe("not_at_venue");
    expect(d.atVenue).toBe(false);
    expect(d.distanceM).toBeGreaterThan(800);
  });

  it("an off-site shift is flagged and never refused", () => {
    const d = decidePhoneClock(phone({ point: north(900), shift: shift({ offSite: true }) }));
    expect(d.refused).toBeNull();
    expect(d.atVenue).toBe(false);
    expect(d.flags).toEqual(["off_site"]);
  });

  it("a remote shift away from the place is flagged remote; at the place it is not", () => {
    const away = decidePhoneClock(
      phone({ point: north(900), shift: shift({ remoteAllowed: true }) }),
    );
    expect(away.refused).toBeNull();
    expect(away.flags).toEqual(["remote"]);
    const here = decidePhoneClock(
      phone({ point: north(10), shift: shift({ remoteAllowed: true }) }),
    );
    expect(here.flags).toEqual([]);
  });

  it("a weak reading is unknown and not refused", () => {
    // 300 m away with a 500 m circle could still be inside the 150 m radius (300 - 500 < 150)
    const d = decidePhoneClock(phone({ point: north(300), accuracyM: 500 }));
    expect(d.refused).toBeNull();
    expect(d.atVenue).toBeNull();
    expect(d.flags).toEqual(["weak_location"]);
  });

  it("no pin or no reading is unknown and not refused", () => {
    expect(decidePhoneClock(phone({ pin: null })).flags).toEqual(["no_venue_pin"]);
    expect(decidePhoneClock(phone({ pin: null })).refused).toBeNull();
    expect(decidePhoneClock(phone({ point: null, accuracyM: null })).flags).toEqual([
      "weak_location",
    ]);
  });

  it("no shift records no_shift, with no place check and no refusal", () => {
    const d = decidePhoneClock(phone({ shift: null, pin: null, point: north(5000) }));
    expect(d).toEqual({
      refused: null,
      recordedOffline: false,
      atVenue: null,
      distanceM: null,
      flags: ["no_shift"],
    });
  });

  it("late and early come from the setting windows", () => {
    expect(decidePhoneClock(phone({ now: at(20) })).flags).toEqual(["late"]);
    expect(decidePhoneClock(phone({ now: at(-45) })).flags).toEqual(["early"]);
    expect(decidePhoneClock(phone({ kind: "out", now: at(500) })).flags).toEqual(["no_open_in"]);
  });

  it("an offline event is marked, and timed by the moment the phone saw", () => {
    const d = decidePhoneClock(phone({ now: at(90), phoneSeenAt: at(5) }));
    expect(d.recordedOffline).toBe(true);
    expect(d.flags).toEqual(["offline"]);
    const late = decidePhoneClock(phone({ now: at(120), phoneSeenAt: at(40) }));
    expect(late.flags).toEqual(["offline", "late"]);
  });

  it("a recent phone time is not offline", () => {
    const d = decidePhoneClock(phone({ now: at(2), phoneSeenAt: at(1) }));
    expect(d.recordedOffline).toBe(false);
    expect(d.flags).toEqual([]);
  });

  it("duplicate_in and no_open_in come from the person's last event", () => {
    expect(decidePhoneClock(phone({ lastKind: "in" })).flags).toEqual(["duplicate_in"]);
    expect(decidePhoneClock(phone({ kind: "out", lastKind: "in" })).flags).toEqual([]);
    expect(decidePhoneClock(phone({ kind: "out", lastKind: "out" })).flags).toEqual(["no_open_in"]);
  });

  it("flags are in closed-list order", () => {
    const d = decidePhoneClock(
      phone({ now: at(120), phoneSeenAt: at(40), lastKind: "in", shift: shift({ offSite: true }) }),
    );
    expect(d.flags).toEqual(["off_site", "offline", "late", "duplicate_in"]);
  });

  describe("missing location setting", () => {
    it("flag (the default) records a clock-in with no reading and the weak_location flag", () => {
      for (const missingLocation of [undefined, "flag" as const]) {
        const d = decidePhoneClock(phone({ point: null, accuracyM: null, missingLocation }));
        expect(d.refused).toBeNull();
        expect(d.flags).toEqual(["weak_location"]);
      }
    });

    it("refuse turns a clock-in with no reading at all into location_required", () => {
      const d = decidePhoneClock(
        phone({ point: null, accuracyM: null, missingLocation: "refuse" }),
      );
      expect(d.refused).toBe("location_required");
    });

    it("refuse also applies to a venue with no pin and to a clock-in with no shift when nothing was sent", () => {
      expect(
        decidePhoneClock(phone({ point: null, pin: null, missingLocation: "refuse" })).refused,
      ).toBe("location_required");
      expect(
        decidePhoneClock(phone({ point: null, shift: null, missingLocation: "refuse" })).refused,
      ).toBe("location_required");
    });

    it("refuse never refuses a missing reading on an off-site or remote shift (no place to prove)", () => {
      for (const s of [shift({ offSite: true }), shift({ remoteAllowed: true })])
        expect(
          decidePhoneClock(
            phone({ point: null, accuracyM: null, shift: s, missingLocation: "refuse" }),
          ).refused,
        ).toBeNull();
    });

    it("refuse never refuses a reading that was sent: weak, pinless or on site stays as before", () => {
      const weak = decidePhoneClock(
        phone({ point: north(300), accuracyM: 500, missingLocation: "refuse" }),
      );
      expect(weak.refused).toBeNull();
      expect(weak.flags).toEqual(["weak_location"]);
      const noPin = decidePhoneClock(phone({ pin: null, missingLocation: "refuse" }));
      expect(noPin.refused).toBeNull();
      expect(noPin.flags).toEqual(["no_venue_pin"]);
      const here = decidePhoneClock(phone({ point: north(10), missingLocation: "refuse" }));
      expect(here.refused).toBeNull();
      expect(here.flags).toEqual([]);
    });

    it("refuse leaves the away-from-the-venue refusal as it was", () => {
      expect(
        decidePhoneClock(phone({ point: north(900), missingLocation: "refuse" })).refused,
      ).toBe("not_at_venue");
    });
  });
});
