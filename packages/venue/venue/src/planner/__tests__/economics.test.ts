import { describe, expect, it } from "vitest";
import {
  SAMPLE_ASSUMPTIONS,
  evaluateOption,
  type Assumptions,
  type OptionEvaluation,
} from "../economics";
import { CONCEPT_LINE, type PlanOption } from "../types";

const pitch = { kind: "football", name: "Pitch", w: 60, d: 40, parts: 2 };
const small = (name: string) => ({ kind: "futsal", name, w: 40, d: 20 });
const padel = (name: string) => ({ kind: "padel", name, w: 20, d: 10 });
const clubhouse = { kind: "reception", name: "Clubhouse", w: 12, d: 10 };

const A: PlanOption = {
  key: "A",
  label: "Football first",
  spaces: [pitch, small("Pitch 2"), clubhouse],
};
const B: PlanOption = {
  key: "B",
  label: "Mixed",
  spaces: [pitch, padel("Court 1"), padel("Court 2"), clubhouse],
};
const C: PlanOption = {
  key: "C",
  label: "Courts",
  spaces: [
    small("Pitch 1"),
    small("Pitch 2"),
    padel("Court 1"),
    padel("Court 2"),
    padel("Court 3"),
    clubhouse,
  ],
};

const run = (o: PlanOption, s: "base" | "cautious"): OptionEvaluation =>
  evaluateOption(o, SAMPLE_ASSUMPTIONS, s);

describe("evaluateOption, the brief's sample, base case", () => {
  const [a, b, c] = [run(A, "base"), run(B, "base"), run(C, "base")];

  it("football sessions a week: 84, 56, 56", () => {
    expect([a, b, c].map((r) => r.footballSessionsPerWeek)).toEqual([84, 56, 56]);
  });
  it("places offered a week: 1,120, 784, 672", () => {
    expect([a, b, c].map((r) => r.placesOfferedPerWeek)).toEqual([1120, 784, 672]);
  });
  it("members: A 448 and C 269 as in the brief; B is 314 (the brief's 313 is 313.6 cut down)", () => {
    expect(a.membersItCanHold).toBe(448);
    expect(b.membersItCanHold).toBe(314);
    expect(c.membersItCanHold).toBe(269);
  });
  it("padel hours booked: none, 56 (28 and 28), 84 (42 and 42)", () => {
    expect([a, b, c].map((r) => r.padelHoursBookedPerWeek)).toEqual([0, 56, 84]);
    expect([b.padelLessonHoursPerWeek, b.padelHireHoursPerWeek]).toEqual([28, 28]);
    expect([c.padelLessonHoursPerWeek, c.padelHireHoursPerWeek]).toEqual([42, 42]);
  });
  it("coached hours and coaches: 84 and 5, 84 and 5, 98 and 5", () => {
    expect([a, b, c].map((r) => [r.coachedHoursPerWeek, r.coachesNeeded])).toEqual([
      [84, 5],
      [84, 5],
      [98, 5],
    ]);
  });
  it("running costs: 120,000.00, 126,000.00, 129,000.00", () => {
    expect([a, b, c].map((r) => r.runningCosts)).toEqual([12_000_000, 12_600_000, 12_900_000]);
  });
  it("football income is members x AED 800.00", () => {
    expect([a, b, c].map((r) => r.incomeFootball)).toEqual([
      448 * 80_000,
      314 * 80_000,
      269 * 80_000,
    ]);
    expect(a.incomeFootball).toBe(35_840_000);
    expect(c.incomeFootball).toBe(21_520_000);
  });
  it("option A income, left and months match the brief exactly", () => {
    expect(a.incomeTotal).toBe(35_840_000);
    expect(a.leftAMonth).toBe(23_840_000);
    expect(a.monthsToEarnBack).toBe(4.8);
  });
  it("padel income from one formula (lessons x places x fill x price, hire x price), 4 weeks", () => {
    expect([b.incomePadelLessons, b.incomePadelHire, b.incomePadel]).toEqual([
      3_584_000, 2_240_000, 5_824_000,
    ]);
    expect([c.incomePadelLessons, c.incomePadelHire, c.incomePadel]).toEqual([
      5_376_000, 3_360_000, 8_736_000,
    ]);
  });
  it("option C months match the brief (9.3); B is 7.7 where the brief says 7.8", () => {
    expect(c.monthsToEarnBack).toBe(9.3);
    expect(b.monthsToEarnBack).toBe(7.7);
  });
});

describe("evaluateOption, the brief's sample, cautious case", () => {
  const [a, b, c] = [run(A, "cautious"), run(B, "cautious"), run(C, "cautious")];

  it("football sessions 60, 40, 40 and coaches 3, 3, 4", () => {
    expect([a, b, c].map((r) => r.footballSessionsPerWeek)).toEqual([60, 40, 40]);
    expect([a, b, c].map((r) => r.coachesNeeded)).toEqual([3, 3, 4]);
  });
  it("costs 102,000.00, 108,000.00, 120,000.00", () => {
    expect([a, b, c].map((r) => r.runningCosts)).toEqual([10_200_000, 10_800_000, 12_000_000]);
  });
  it("income 192,000.00, 169,600.00, 168,000.00 exactly as the brief", () => {
    expect([a, b, c].map((r) => r.incomeTotal)).toEqual([19_200_000, 16_960_000, 16_800_000]);
  });
  it("left 90,000.00, 61,600.00, 48,000.00 and months 12.8, 23.1, 33.5", () => {
    expect([a, b, c].map((r) => r.leftAMonth)).toEqual([9_000_000, 6_160_000, 4_800_000]);
    expect([a, b, c].map((r) => r.monthsToEarnBack)).toEqual([12.8, 23.1, 33.5]);
  });
});

describe("evaluateOption, rules", () => {
  it("counts coached hours in hours, not sessions, when a session is not an hour", () => {
    const sixty = evaluateOption(B, SAMPLE_ASSUMPTIONS, "base");
    const r = evaluateOption(B, { ...SAMPLE_ASSUMPTIONS, sessionMinutes: 90 }, "base");
    const minutes = r.footballSessionsPerWeek * 90;
    const lessons = r.padelLessonHoursPerWeek;
    expect(sixty.coachedHoursPerWeek).toBe(
      sixty.footballSessionsPerWeek + sixty.padelLessonHoursPerWeek,
    );
    expect(r.coachedHoursPerWeek).toBe(Math.floor((2 * minutes + 60) / 120) + lessons);
  });

  it("labels every money field 'Your figure' and carries the concept line", () => {
    const r = run(B, "base");
    expect(Object.values(r.origins).every((o) => o === "Your figure")).toBe(true);
    expect(r.conceptLine).toBe(CONCEPT_LINE);
    expect(r.currency).toBe("AED");
  });

  it("money fields are whole minor units", () => {
    for (const o of [A, B, C]) {
      for (const s of ["base", "cautious"] as const) {
        const r = run(o, s);
        for (const f of [
          "incomeFootball",
          "incomePadel",
          "incomeTotal",
          "runningCosts",
          "leftAMonth",
        ] as const) {
          expect(Number.isInteger(r[f])).toBe(true);
        }
      }
    }
  });

  it("an unsplit pitch offers one session space; a split one offers its halves", () => {
    const whole: PlanOption = { key: "W", label: "w", spaces: [{ ...pitch, parts: 1 }] };
    expect(run(whole, "base").footballSessionsPerWeek).toBe(28);
    expect(run({ key: "S", label: "s", spaces: [pitch] }, "base").footballSessionsPerWeek).toBe(56);
  });

  it("no set-up estimate: months is null and set-up is null", () => {
    const r = evaluateOption(A, { ...SAMPLE_ASSUMPTIONS, setUp: {} }, "base");
    expect(r.setUp).toBeNull();
    expect(r.monthsToEarnBack).toBeNull();
  });

  it("months is null when nothing is left a month", () => {
    const dear: Assumptions = {
      ...SAMPLE_ASSUMPTIONS,
      costs: { ...SAMPLE_ASSUMPTIONS.costs, groundRent: 100_000_000 },
    };
    const r = evaluateOption(A, dear, "base");
    expect(r.leftAMonth).toBeLessThan(0);
    expect(r.monthsToEarnBack).toBeNull();
  });

  it("an option with no sessions needs no coaches", () => {
    const r = run({ key: "Z", label: "z", spaces: [clubhouse] }, "base");
    expect(r.coachesNeeded).toBe(0);
    expect(r.incomeTotal).toBe(0);
  });

  it("a session space with no places figure adds nothing and is named", () => {
    const hall = { kind: "basketball", name: "Hall", w: 32, d: 19 };
    const r = run({ key: "H", label: "h", spaces: [pitch, hall] }, "base");
    expect(r.notCounted).toEqual(["Hall"]);
    expect(r.footballSessionsPerWeek).toBe(56);
  });

  it("refuses a percent outside 0 to 100", () => {
    const bad: Assumptions = {
      ...SAMPLE_ASSUMPTIONS,
      scenarios: {
        ...SAMPLE_ASSUMPTIONS.scenarios,
        base: { hoursBookedPercent: 120, placesFilledPercent: 80 },
      },
    };
    expect(() => evaluateOption(A, bad, "base")).toThrow(RangeError);
  });
});
