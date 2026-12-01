import { describe, expect, it } from "vitest";

import { dayOfYear, DEFAULT_PIN, sunPosition } from "../sun";
import { sunFor, type Place } from "#core/scene/lighting";

/*
 * G3: the sun by place, date and time. Known positions with sensible tolerances (the formula is good to well
 * under a degree; the tolerances leave room for the equation of time). The azimuth is compass degrees
 * clockwise from true north: east 90, south 180, west 270.
 */

const deg = (r: number) => (r * 180) / Math.PI;
const EQUINOX = dayOfYear("2026-03-21");
const DUBAI = { lat: DEFAULT_PIN.lat, lng: DEFAULT_PIN.lng, utcOffset: 4 };

describe("dayOfYear", () => {
  it("counts from 1 on the first of January, through a leap year", () => {
    expect(dayOfYear("2026-01-01")).toBe(1);
    expect(dayOfYear("2026-03-21")).toBe(80);
    expect(dayOfYear("2026-11-12")).toBe(316);
    expect(dayOfYear("2026-12-31")).toBe(365);
    expect(dayOfYear("2028-12-31")).toBe(366);
  });
});

describe("the sun at the equator on an equinox", () => {
  const at = (hour: number) => sunPosition({ lat: 0, lng: 0, day: EQUINOX, hour, utcOffset: 0 });
  it("is near the zenith at noon", () => {
    expect(at(12).elDeg).toBeGreaterThan(85);
  });
  it("rises in the east and sets in the west, near the horizon at 6 and 18", () => {
    const rise = at(6);
    const set = at(18);
    expect(Math.abs(rise.elDeg)).toBeLessThan(4);
    expect(Math.abs(set.elDeg)).toBeLessThan(4);
    expect(deg(rise.az)).toBeGreaterThan(85);
    expect(deg(rise.az)).toBeLessThan(95);
    expect(deg(set.az)).toBeGreaterThan(265);
    expect(deg(set.az)).toBeLessThan(275);
  });
  it("is below the horizon at midnight", () => {
    expect(at(0).elDeg).toBeLessThan(-60);
  });
});

describe("the sun over Dubai (the sample academy)", () => {
  const at = (day: string, hour: number, o = DUBAI) =>
    sunPosition({ ...o, day: dayOfYear(day), hour });
  it("on 12 November noon stands about 47 degrees high, due south", () => {
    const s = at("2026-11-12", 12);
    expect(s.elDeg).toBeGreaterThan(45);
    expect(s.elDeg).toBeLessThan(49);
    expect(deg(s.az)).toBeGreaterThan(165);
    expect(deg(s.az)).toBeLessThan(195);
  });
  it("is east of south in the morning and west of south in the afternoon, rising towards noon", () => {
    const am = at("2026-11-12", 9);
    const noon = at("2026-11-12", 12);
    const pm = at("2026-11-12", 15);
    expect(deg(am.az)).toBeLessThan(180);
    expect(deg(am.az)).toBeGreaterThan(90);
    expect(deg(pm.az)).toBeGreaterThan(180);
    expect(deg(pm.az)).toBeLessThan(270);
    expect(am.elDeg).toBeLessThan(noon.elDeg);
    expect(pm.elDeg).toBeLessThan(noon.elDeg);
  });
  it("is low at the winter solstice (about 41 degrees) and nearly overhead at the summer one (about 85)", () => {
    const winter = at("2026-12-21", 12);
    const summer = at("2026-06-21", 12);
    expect(winter.elDeg).toBeGreaterThan(39);
    expect(winter.elDeg).toBeLessThan(43);
    expect(summer.elDeg).toBeGreaterThan(80);
  });
  it("the local clock's offset matters: noon at +4 is higher than the same hour at +1", () => {
    expect(at("2026-11-12", 12).elDeg).toBeGreaterThan(
      at("2026-11-12", 12, { ...DUBAI, utcOffset: 1 }).elDeg + 15,
    );
  });
  it("the sun is below the horizon at night", () => {
    expect(at("2026-11-12", 0).elDeg).toBeLessThan(0);
    expect(at("2026-11-12", 23).elDeg).toBeLessThan(0);
  });
});

describe("sunFor: the sun in the plan's frame, from a place", () => {
  const place = (p: Partial<Place> = {}): Place => ({
    pin: { lat: DUBAI.lat, lng: DUBAI.lng },
    bearingDeg: 0,
    date: "2026-11-12",
    utcOffset: 4,
    ...p,
  });
  it("turns the azimuth by the plot's bearing and leaves the elevation alone", () => {
    const a = sunFor(10, place());
    const b = sunFor(10, place({ bearingDeg: 90 }));
    expect(b.elDeg).toBeCloseTo(a.elDeg, 9);
    expect(b.azPlan).toBeCloseTo(a.azPlan - Math.PI / 2, 9);
  });
  it("a new date or UTC offset moves the sun (setPlace has something to change)", () => {
    const nov = sunFor(12, place());
    const jun = sunFor(12, place({ date: "2026-06-21" }));
    const west = sunFor(12, place({ utcOffset: 1 }));
    expect(jun.elDeg).toBeGreaterThan(nov.elDeg + 30);
    expect(west.elDeg).toBeLessThan(nov.elDeg - 15);
  });
  it("without a pin it uses the default place", () => {
    expect(sunFor(15, place({ pin: null })).elDeg).toBeCloseTo(sunFor(15, place()).elDeg, 9);
  });
});
