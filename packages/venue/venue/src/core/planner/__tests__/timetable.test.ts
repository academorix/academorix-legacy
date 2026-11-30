import { describe, expect, it } from "vitest";
import {
  draftTimetable,
  isClubhouse,
  isSessionSpace,
  toClock,
  toMinutes,
  type BookableHours,
} from "../timetable";
import type { PlanOption } from "../types";

/** The brief's bookable hours: Saturday to Thursday 15:00 to 21:00 and Friday 16:00 to 20:00 (0 = Sunday, 5 = Friday, 6 = Saturday). */
const SAMPLE_HOURS: BookableHours[] = [
  ...([6, 0, 1, 2, 3, 4] as const).map((weekday) => ({ weekday, from: "15:00", to: "21:00" })),
  { weekday: 5, from: "16:00", to: "20:00" },
];

const clubhouse = { kind: "reception", name: "Clubhouse", w: 12, d: 10 };
const pitch60 = { kind: "football", name: "Pitch 60 x 40", w: 60, d: 40, parts: 2 };
const pitch40 = { kind: "futsal", name: "Pitch 40 x 20", w: 40, d: 20 };
const padel = (n: number) => ({ kind: "padel", name: `Padel ${n}`, w: 20, d: 10 });

const A: PlanOption = { key: "A", label: "Football first", spaces: [pitch60, pitch40, clubhouse] };
const B: PlanOption = {
  key: "B",
  label: "Mixed",
  spaces: [pitch60, padel(1), padel(2), clubhouse],
};
const C: PlanOption = {
  key: "C",
  label: "Courts",
  spaces: [
    { ...pitch40, name: "Pitch 1" },
    { ...pitch40, name: "Pitch 2" },
    padel(1),
    padel(2),
    padel(3),
    clubhouse,
  ],
};

const footballBooked = (t: ReturnType<typeof draftTimetable>) =>
  t.spaces
    .filter((s) => s.kind === "football" || s.kind === "futsal")
    .reduce((n, s) => n + (s.bookedPerWeek ?? 0), 0);

describe("clock helpers", () => {
  it("converts HH:MM to minutes and back", () => {
    expect(toMinutes("15:00")).toBe(900);
    expect(toMinutes("9:30")).toBe(570);
    expect(toMinutes("24:00")).toBe(1440);
    expect(toClock(960)).toBe("16:00");
    expect(toClock(545)).toBe("09:05");
  });

  it("refuses anything that is not a time", () => {
    for (const bad of ["", "3pm", "25:00", "12:60", "24:30", "12:5"]) {
      expect(() => toMinutes(bad)).toThrow(RangeError);
    }
  });
});

describe("which spaces hold sessions", () => {
  it("counts pitches and courts, not the clubhouse or zones", () => {
    expect(isSessionSpace(pitch60)).toBe(true);
    expect(isSessionSpace(padel(1))).toBe(true);
    expect(isSessionSpace(clubhouse)).toBe(false);
    expect(isSessionSpace({ kind: "pickup", name: "Pickup zone" })).toBe(false);
    expect(isSessionSpace({ kind: "car-park", name: "Car park" })).toBe(false);
    expect(isSessionSpace({ kind: "not-a-kind", name: "Slab" })).toBe(false);
  });

  it("knows the clubhouse by kind or by name, but not an outdoor pitch with the word in its name", () => {
    expect(isClubhouse({ kind: "reception", name: "Front" })).toBe(true);
    expect(isClubhouse({ kind: "multi-use", name: "Clubhouse" })).toBe(true);
    expect(isClubhouse({ kind: "football", name: "Clubhouse Pitch" })).toBe(false);
    expect(isSessionSpace({ kind: "football", name: "Clubhouse Pitch" })).toBe(true);
  });
});

describe("the sample hours", () => {
  it("give 40 hours a week for each space, in 40 one-hour sessions", () => {
    const t = draftTimetable(B, SAMPLE_HOURS, 60);
    expect(t.spaces).toHaveLength(4);
    for (const s of t.spaces) {
      expect(s.slotsPerWeek).toBe(40);
      expect(s.unusedMinutesPerWeek).toBe(0);
      expect(s.days.reduce((n, d) => n + d.windowMinutes, 0)).toBe(40 * 60);
    }
  });

  it("run 6 slots a day Saturday to Thursday and 4 on Friday", () => {
    const [first] = draftTimetable(B, SAMPLE_HOURS, 60).spaces;
    expect(first?.days.map((d) => d.slots.length)).toEqual([6, 6, 6, 6, 6, 4, 6]);
    expect(first?.days[5]?.slots[0]).toEqual({ start: "16:00", end: "17:00" });
    expect(first?.days[5]?.slots[3]).toEqual({ start: "19:00", end: "20:00" });
    expect(first?.days[6]?.slots[5]).toEqual({ start: "20:00", end: "21:00" });
  });

  it("count a split pitch by its parts, named half A and half B", () => {
    const t = draftTimetable(B, SAMPLE_HOURS, 60);
    expect(t.spaces.map((s) => s.name)).toEqual([
      "Pitch 60 x 40, half A",
      "Pitch 60 x 40, half B",
      "Padel 1",
      "Padel 2",
    ]);
    expect(t.spaces.map((s) => s.partOf)).toEqual(["Pitch 60 x 40", "Pitch 60 x 40", null, null]);
  });

  it("give the brief's football sessions a week at 70% of hours: 84, 56, 56", () => {
    expect(footballBooked(draftTimetable(A, SAMPLE_HOURS, 60, 70))).toBe(84);
    expect(footballBooked(draftTimetable(B, SAMPLE_HOURS, 60, 70))).toBe(56);
    expect(footballBooked(draftTimetable(C, SAMPLE_HOURS, 60, 70))).toBe(56);
  });

  it("give the cautious case at 50%: 60, 40, 40", () => {
    expect(footballBooked(draftTimetable(A, SAMPLE_HOURS, 60, 50))).toBe(60);
    expect(footballBooked(draftTimetable(B, SAMPLE_HOURS, 60, 50))).toBe(40);
    expect(footballBooked(draftTimetable(C, SAMPLE_HOURS, 60, 50))).toBe(40);
  });

  it("give the padel hours booked a week at 70%: none, 56, 84", () => {
    const padelBooked = (o: PlanOption) =>
      draftTimetable(o, SAMPLE_HOURS, 60, 70)
        .spaces.filter((s) => s.kind === "padel")
        .reduce((n, s) => n + (s.bookedPerWeek ?? 0), 0);
    expect(padelBooked(A)).toBe(0);
    expect(padelBooked(B)).toBe(56);
    expect(padelBooked(C)).toBe(84);
  });

  it("total the slots of every space", () => {
    expect(draftTimetable(A, SAMPLE_HOURS, 60).totalSlotsPerWeek).toBe(3 * 40);
    expect(draftTimetable(B, SAMPLE_HOURS, 60).totalSlotsPerWeek).toBe(4 * 40);
    expect(draftTimetable(C, SAMPLE_HOURS, 60).totalSlotsPerWeek).toBe(5 * 40);
  });

  it("leave booked figures empty when no fill is given", () => {
    const t = draftTimetable(B, SAMPLE_HOURS, 60);
    expect(t.fillPercent).toBeNull();
    expect(t.totalBookedPerWeek).toBeNull();
    expect(t.spaces[0]?.bookedPerWeek).toBeNull();
  });
});

describe("windows that are not whole sessions, empty days and odd input", () => {
  const oneDay = (from: string, to: string): BookableHours[] => [{ weekday: 1, from, to }];

  it("keeps whole sessions and reports the remainder as minutes", () => {
    // 15:00 to 21:30 with 90-minute sessions: 4 sessions (6 h) and 30 minutes left over.
    const t = draftTimetable(B, oneDay("15:00", "21:30"), 90);
    const monday = t.spaces[0]?.days[1];
    expect(monday?.slots).toHaveLength(4);
    expect(monday?.slots.at(-1)).toEqual({ start: "19:30", end: "21:00" });
    expect(monday?.windowMinutes).toBe(390);
    expect(monday?.unusedMinutes).toBe(30);
    expect(t.spaces[0]?.unusedMinutesPerWeek).toBe(30);
  });

  it("gives no slot when the window is shorter than one session", () => {
    const monday = draftTimetable(B, oneDay("15:00", "15:45"), 60).spaces[0]?.days[1];
    expect(monday?.slots).toEqual([]);
    expect(monday?.unusedMinutes).toBe(45);
  });

  it("returns seven empty days and zero totals for no hours", () => {
    const t = draftTimetable(B, [], 60, 70);
    expect(t.spaces).toHaveLength(4);
    expect(t.spaces[0]?.days).toHaveLength(7);
    expect(t.totalSlotsPerWeek).toBe(0);
    expect(t.totalBookedPerWeek).toBe(0);
    expect(t.spaces[0]?.days.every((d) => d.windowMinutes === 0 && d.slots.length === 0)).toBe(
      true,
    );
  });

  it("ignores a window that ends at or before it starts", () => {
    const t = draftTimetable(B, [...oneDay("18:00", "18:00"), ...oneDay("20:00", "19:00")], 60);
    expect(t.totalSlotsPerWeek).toBe(0);
  });

  it("counts overlapping windows once, and keeps separate windows separate", () => {
    const overlap = draftTimetable(
      pitch40Option(),
      [...oneDay("15:00", "18:00"), ...oneDay("17:00", "20:00")],
      60,
    );
    expect(overlap.spaces[0]?.days[1]?.windowMinutes).toBe(300);
    expect(overlap.spaces[0]?.slotsPerWeek).toBe(5);

    const split = draftTimetable(
      pitch40Option(),
      [...oneDay("09:00", "10:30"), ...oneDay("15:00", "16:30")],
      60,
    );
    // each window gives one session and leaves 30 minutes
    expect(split.spaces[0]?.slotsPerWeek).toBe(2);
    expect(split.spaces[0]?.unusedMinutesPerWeek).toBe(60);
  });

  it("allows a window that runs to 24:00", () => {
    expect(draftTimetable(pitch40Option(), oneDay("22:00", "24:00"), 60).totalSlotsPerWeek).toBe(2);
  });

  it("gives an option with no clubhouse the same space timetable", () => {
    const t = draftTimetable(
      { key: "X", label: "No clubhouse", spaces: [pitch40] },
      SAMPLE_HOURS,
      60,
    );
    expect(t.spaces).toHaveLength(1);
    expect(t.spaces[0]?.slotsPerWeek).toBe(40);
  });

  it("gives an option with no session space an empty timetable", () => {
    const t = draftTimetable(
      { key: "X", label: "Rooms", spaces: [clubhouse] },
      SAMPLE_HOURS,
      60,
      70,
    );
    expect(t.spaces).toEqual([]);
    expect(t.totalSlotsPerWeek).toBe(0);
    expect(t.totalBookedPerWeek).toBe(0);
  });

  it("splits a three-part space into parts A to C", () => {
    const t = draftTimetable(
      { key: "X", label: "Thirds", spaces: [{ ...pitch60, parts: 3 }] },
      SAMPLE_HOURS,
      60,
    );
    expect(t.spaces.map((s) => s.name)).toEqual([
      "Pitch 60 x 40, part A",
      "Pitch 60 x 40, part B",
      "Pitch 60 x 40, part C",
    ]);
  });

  it("rounds booked sessions half up and clamps the fill to 0 to 100", () => {
    // 5 slots at 50% = 2.5, which rounds up to 3
    const five = draftTimetable(pitch40Option(), oneDay("15:00", "20:00"), 60, 50);
    expect(five.spaces[0]?.bookedPerWeek).toBe(3);
    expect(draftTimetable(B, SAMPLE_HOURS, 60, 250).fillPercent).toBe(100);
    expect(draftTimetable(B, SAMPLE_HOURS, 60, -5).totalBookedPerWeek).toBe(0);
  });

  it("does not share slot objects between spaces", () => {
    const t = draftTimetable(B, SAMPLE_HOURS, 60);
    const a = t.spaces[0]?.days[0]?.slots[0];
    const b = t.spaces[1]?.days[0]?.slots[0];
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
  });

  it("refuses a session length that is not a whole number above 0, and a weekday outside 0 to 6", () => {
    for (const bad of [0, -60, 45.5, Number.NaN]) {
      expect(() => draftTimetable(B, SAMPLE_HOURS, bad)).toThrow(RangeError);
    }
    expect(() =>
      draftTimetable(B, [{ weekday: 7 as never, from: "15:00", to: "21:00" }], 60),
    ).toThrow(RangeError);
    expect(() => draftTimetable(B, [{ weekday: 1, from: "3pm", to: "21:00" }], 60)).toThrow(
      RangeError,
    );
  });
});

function pitch40Option(): PlanOption {
  return { key: "P", label: "One pitch", spaces: [pitch40] };
}
