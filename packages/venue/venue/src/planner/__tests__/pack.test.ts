import { describe, expect, it } from "vitest";
import { SAMPLE_ASSUMPTIONS } from "../economics";
import type { PositionedOption } from "../fit";
import {
  PLAN_METRES_PER_UNIT,
  buildPlanningPack,
  formatMinor,
  packLines,
  type DemandPage,
  type FindingsPage,
  type NumbersPage,
  type PackInput,
  type PackPage,
  type PlanPage,
  type PlanningPack,
  type RulesPage,
  type TimetablePage,
} from "../pack";
import { CONCEPT_LINE, type PlanPlot } from "../types";

/** The brief's sample plan: Al Ain North, a 100 x 60 m plot, option B (mixed). */
const plot: PlanPlot = { w: 100, d: 60, bearingDeg: 90 };

const B: PositionedOption = {
  key: "B",
  label: "Mixed",
  spaces: [
    { kind: "football", name: "Pitch 60 x 40", w: 60, d: 40, parts: 2, x: 3, y: 3 },
    { kind: "padel", name: "Padel 1", w: 20, d: 10, x: 70, y: 5 },
    { kind: "padel", name: "Padel 2", w: 20, d: 10, x: 70, y: 20 },
    { kind: "reception", name: "Clubhouse", w: 12, d: 10, x: 70, y: 40 },
  ],
};

const input: PackInput = {
  planName: "Al Ain North",
  plot,
  option: B,
  assumptions: SAMPLE_ASSUMPTIONS,
  evidence: {
    waitingList: 31,
    enquiries: 22,
    hireRequests: 22,
    period: "last month",
    groups: [
      { label: "U10 Boys", count: 14 },
      { label: "U12 Girls", count: 9 },
      { label: "Mini Kickers", count: 8 },
    ],
  },
};

const pack = buildPlanningPack(input);
const pageOf = <T extends PackPage>(p: PlanningPack, kind: T["kind"]): T =>
  p.pages.find((x) => x.kind === kind) as T;

describe("the pack's shape", () => {
  it("has the eight pages in order for option B", () => {
    expect(pack.pages.map((p) => p.kind)).toEqual([
      "cover",
      "plan",
      "still3d",
      "numbers",
      "demand",
      "findings",
      "timetable",
      "rules",
    ]);
    expect(pack.pages.map((p) => p.page)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(pack.generatedFor).toEqual({ optionKey: "B", planName: "Al Ain North" });
    expect(pack.title).toBe("Planning pack: Al Ain North, Option B");
  });

  it("carries the concept line on the pack and on every page", () => {
    expect(pack.conceptLine).toBe(CONCEPT_LINE);
    for (const p of pack.pages) expect(p.conceptLine).toBe(CONCEPT_LINE);
  });

  it("is the same twice and survives a JSON round trip", () => {
    expect(buildPlanningPack(input)).toEqual(pack);
    expect(JSON.parse(JSON.stringify(pack))).toEqual(pack);
    expect(JSON.stringify(buildPlanningPack(input))).toBe(JSON.stringify(pack));
  });

  it("does not change what it is given", () => {
    const before = JSON.stringify(input);
    buildPlanningPack(input);
    expect(JSON.stringify(input)).toBe(before);
  });
});

describe("the plan and the still", () => {
  it("lists the placed rectangles in metres at a fixed scale with the bearing", () => {
    const plan = pageOf<PlanPage>(pack, "plan");
    expect(plan.plot).toMatchObject({ along: 100, across: 60, bearingDeg: 90 });
    expect(plan.scale.metresPerUnit).toBe(PLAN_METRES_PER_UNIT);
    expect(plan.spaces).toHaveLength(4);
    expect(plan.spaces[0]).toMatchObject({
      label: "Pitch 60 x 40",
      kind: "football",
      w: 60,
      d: 40,
      x: 3,
      y: 3,
      placed: true,
      parts: 2,
      sizeText: "60 x 40 m",
    });
  });

  it("places an option with no positions by the packing rule, so option B has x and y for every space", () => {
    const loose = buildPlanningPack({
      ...input,
      option: { ...B, spaces: B.spaces.map(({ x: _x, y: _y, ...s }) => s) },
    });
    const plan = pageOf<PlanPage>(loose, "plan");
    expect(plan.spaces).toHaveLength(4);
    for (const s of plan.spaces) {
      expect(s.placed).toBe(true);
      expect(typeof s.x).toBe("number");
      expect(typeof s.y).toBe("number");
    }
    // The pitch's body sits 3 m inside its zone, which starts at the plot's corner.
    expect(plan.spaces[0]).toMatchObject({ label: "Pitch 60 x 40", x: 3, y: 3, w: 60, d: 40 });
    // Nothing leaves the plot, and the same place is the one the fit check and the 3D model use.
    for (const s of plan.spaces) {
      expect((s.x as number) + s.w).toBeLessThanOrEqual(plan.plot.along);
      expect((s.y as number) + s.d).toBeLessThanOrEqual(plan.plot.across);
    }
    expect(
      buildPlanningPack({
        ...input,
        option: { ...B, spaces: B.spaces.map(({ x: _x, y: _y, ...s }) => s) },
      }),
    ).toEqual(loose);
  });

  it("packs when only some spaces carry a place, never mixing the two", () => {
    const some = buildPlanningPack({
      ...input,
      option: {
        ...B,
        spaces: B.spaces.map(({ x: _x, y: _y, ...s }, i) => (i === 0 ? { ...s, x: 3, y: 3 } : s)),
      },
    });
    const plan = pageOf<PlanPage>(some, "plan");
    expect(plan.spaces.every((s) => s.placed)).toBe(true);
    const rects = plan.spaces.map((s) => ({ x: s.x as number, y: s.y as number, w: s.w, d: s.d }));
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i] as (typeof rects)[number];
        const b = rects[j] as (typeof rects)[number];
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.d && b.y < a.y + a.d;
        expect(overlap).toBe(false);
      }
    }
  });

  it("lists a space the packing refuses as not placed, with no invented position", () => {
    const tooMany = buildPlanningPack({
      ...input,
      option: {
        ...B,
        spaces: [
          { kind: "football", name: "Pitch 1", w: 60, d: 40 },
          { kind: "football", name: "Pitch 2", w: 60, d: 40 },
        ],
      },
    });
    const plan = pageOf<PlanPage>(tooMany, "plan");
    expect(plan.spaces[0]).toMatchObject({ placed: true, x: 3, y: 3 });
    expect(plan.spaces[1]).toMatchObject({ placed: false, x: null, y: null });
  });

  it("describes the 3D still without rendering it", () => {
    const still = pack.pages[2];
    expect(still).toMatchObject({ kind: "still3d", optionKey: "B", camera: "overview" });
    expect((still as { caption: string }).caption).toContain("Option B");
  });

  it("says when the bearing is not set", () => {
    const p = buildPlanningPack({ ...input, plot: { w: 100, d: 60, bearingDeg: null } });
    expect(pageOf<PlanPage>(p, "plan").plot.bearingText).toBe("Bearing of the long side not set");
  });
});

describe("the numbers", () => {
  const numbers = pageOf<NumbersPage>(pack, "numbers");
  const money = (scenario: "base" | "cautious", field: string) =>
    numbers.cases.find((c) => c.scenario === scenario)?.money.find((m) => m.field === field);

  it("reproduces the economics figures for option B (the brief's base rounds 313 and 7.8; the engine says 314 and 7.7)", () => {
    const base = numbers.cases[0];
    expect(base).toMatchObject({
      scenario: "base",
      footballSessionsPerWeek: 56,
      placesOfferedPerWeek: 784,
      membersItCanHold: 314,
      padelHoursPerWeek: 56,
      padelLessonHoursPerWeek: 28,
      padelHireHoursPerWeek: 28,
      coachedHoursPerWeek: 84,
      coachesNeeded: 5,
      monthsToEarnBack: 7.7,
    });
    expect(money("base", "incomeTotal")).toMatchObject({
      minor: 30_944_000,
      text: "AED 309,440.00",
    });
    expect(money("base", "incomeFootball")?.text).toBe("AED 251,200.00");
    expect(money("base", "incomePadel")?.text).toBe("AED 58,240.00");
    expect(money("base", "runningCosts")?.text).toBe("AED 126,000.00");
    expect(money("base", "leftAMonth")?.text).toBe("AED 183,440.00");
    expect(money("base", "setUp")?.text).toBe("AED 1,420,000.00");
    expect(money("cautious", "incomeTotal")?.text).toBe("AED 169,600.00");
    expect(money("cautious", "leftAMonth")?.text).toBe("AED 61,600.00");
    expect(numbers.cases[1]?.monthsToEarnBack).toBe(23.1);
  });

  it("gives every money figure its origin label and keeps money in integers", () => {
    for (const c of numbers.cases) {
      expect(c.money.length).toBeGreaterThan(0);
      for (const m of c.money) {
        expect(m.origin).toBe("Your figure");
        expect(Number.isInteger(m.minor)).toBe(true);
      }
    }
    expect(pack.pages[3]).toMatchObject({ currency: "AED" });
  });

  it("leaves out padel lines for a venue with no padel court and says when there is no set-up figure", () => {
    const noPadel = buildPlanningPack({
      ...input,
      option: { ...B, key: "Z", spaces: [B.spaces[0] as NonNullable<(typeof B.spaces)[0]>] },
    });
    const n = pageOf<NumbersPage>(noPadel, "numbers");
    expect(n.cases[0]?.money.some((m) => m.field === "incomePadel")).toBe(false);
    expect(n.cases[0]?.money.some((m) => m.field === "setUp")).toBe(false);
    expect(n.cases[0]?.monthsText).toBe(
      "No set-up figure was given, so there is no time to earn it back",
    );
  });

  it("formats minor units without a float", () => {
    expect(formatMinor(0, "AED")).toBe("AED 0.00");
    expect(formatMinor(5, "AED")).toBe("AED 0.05");
    expect(formatMinor(142_000_000, "AED")).toBe("AED 1,420,000.00");
    expect(formatMinor(-1_050, "AED")).toBe("AED -10.50");
    expect(() => formatMinor(10.5, "AED")).toThrow(RangeError);
  });
});

describe("demand apart from capacity", () => {
  const demand = pageOf<DemandPage>(pack, "demand");

  it("keeps the two apart, with the plain sentence of the brief", () => {
    const base = demand.cases[0];
    expect(base?.capacity.membersItCanHold).toBe(314);
    expect(base?.demand).toMatchObject({ waitingList: 31, enquiries: 22, hireRequests: 22 });
    expect(base?.sentence).toBe(
      "314 members is what option B can hold, not what you will get. Your waiting list is 31.",
    );
    expect(demand.note).toContain("never added up");
  });

  it("shows group words only as counts text the evidence provides", () => {
    expect(demand.cases[0]?.demand.groupCountsText).toEqual([
      "U10 Boys: 14 on the waiting list",
      "U12 Girls: 9 on the waiting list",
      "Mini Kickers: 8 on the waiting list",
    ]);
    const json = JSON.stringify(pack);
    // Each group word appears only inside its own counts text, in the demand page's `groupCountsText` lists (base + cautious)
    // and the plain export; nowhere else in the model.
    for (const label of ["U10 Boys", "U12 Girls", "Mini Kickers"]) {
      const holders = pack.pages.filter((p) => JSON.stringify(p).includes(label));
      expect(holders.map((p) => p.kind)).toEqual(["demand"]);
      const count = json.split(label).length - 1;
      expect(count).toBe(2);
      expect(json.split(`${label}: `).length - 1).toBe(2);
    }
  });
});

describe("findings, kit, timetable, rules", () => {
  it("lists the fit findings with the sun warning and the kit quantities without prices", () => {
    const f = pageOf<FindingsPage>(pack, "findings");
    expect(f.findings.length).toBeGreaterThan(0);
    expect(f.findings.some((x) => x.level === "ok")).toBe(true);
    const kit = Object.fromEntries(f.kit.map((k) => [k.item, k.quantity]));
    expect(kit).toMatchObject({
      "Check-in station": 1,
      "Front-desk tablet with card reader": 1,
      "Gate reader": 2,
      "Wall screen": 1,
      Defibrillator: 1,
      "First-aid kit": 2,
    });
    for (const k of f.kit) {
      expect(Object.keys(k).sort()).toEqual(["item", "places", "quantity", "suppliedBy"]);
      expect(k.item).not.toMatch(/AED|price|cost/i);
    }
  });

  it("summarises the timetable by space and in total", () => {
    const t = pageOf<TimetablePage>(pack, "timetable");
    expect(t.sessionMinutes).toBe(60);
    expect(t.hoursText).toContain("Friday 16:00 to 20:00");
    expect(t.hoursText).toContain("Saturday 15:00 to 21:00");
    expect(t.rows.map((r) => r.label)).toEqual([
      "Pitch 60 x 40, half A",
      "Pitch 60 x 40, half B",
      "Padel 1",
      "Padel 2",
    ]);
    for (const r of t.rows) {
      expect(r.slotsPerWeek).toBe(40);
      expect(r.bookedPerWeekBase).toBe(28);
      expect(r.bookedPerWeekCautious).toBe(20);
    }
    expect(t.totalSlotsPerWeek).toBe(160);
    expect(t.totalBookedPerWeekBase).toBe(112);
    expect(t.totalBookedPerWeekCautious).toBe(80);
  });

  it("names the rule sets used with their source and read-on date", () => {
    const r = pageOf<RulesPage>(pack, "rules");
    const padel = r.lines.find((l) => l.source === "International Padel Federation");
    expect(padel).toMatchObject({ readOn: "2026-11-16" });
    expect(padel?.text).toContain("20 x 10 m");
    // Football has no federation size here: the line says so and carries no number.
    const football = r.lines.find((l) => l.text.includes("size rule"));
    expect(football?.text).toBe("Football pitch: size rule. Set in your rule set.");
    expect(football?.source).toBeNull();
    expect(r.lines.some((l) => l.text.includes("3 m run-off all round"))).toBe(true);
    expect(r.guidance).toMatch(/^Guidance, not a rule/);
  });
});

describe("what the pack never holds", () => {
  const json = JSON.stringify(pack);

  it("has no key that looks like personal data", () => {
    const keys = new Set<string>();
    const walk = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") {
        for (const [k, val] of Object.entries(v)) {
          keys.add(k);
          walk(val);
        }
      }
    };
    walk(pack);
    const personal =
      /^(name|firstName|lastName|fullName|surname|phone|mobile|email|address|guardian|parent|child|athlete|member|dob|birthDate|photo|avatar)$/i;
    expect([...keys].filter((k) => personal.test(k))).toEqual([]);
    expect(json).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
    expect(json).not.toMatch(/\+\d[\d ()-]{7,}\d|\b\d{3}[ -]\d{3}[ -]\d{4}\b/);
  });

  it("never says approved, certified, safe or compliant", () => {
    expect(json).not.toMatch(/\b(approved?|certified|certify|safe|safety|compliant|compliance)\b/i);
    expect(packLines(pack).join("\n")).not.toMatch(
      /\b(approved?|certified|certify|safe|safety|compliant|compliance)\b/i,
    );
  });

  it("has no em dash", () => {
    expect(json).not.toContain("\u2014");
    expect(packLines(pack).join("\n")).not.toContain("\u2014");
  });
});

describe("packLines", () => {
  const lines = packLines(pack);

  it("ends with the concept line, once", () => {
    expect(lines[lines.length - 1]).toBe(CONCEPT_LINE);
    expect(lines.filter((l) => l === CONCEPT_LINE)).toHaveLength(1);
  });

  it("is flat text with every page's heading and the key figures", () => {
    expect(lines.every((l) => typeof l === "string")).toBe(true);
    expect(lines[0]).toBe(pack.title);
    for (const p of pack.pages) expect(lines).toContain(`${p.page}. ${p.title}`);
    expect(lines).toContain("Income a month: AED 309,440.00 (Your figure)");
    expect(lines).toContain("U10 Boys: 14 on the waiting list");
  });

  it("is the same twice", () => {
    expect(packLines(buildPlanningPack(input))).toEqual(lines);
  });
});

describe("bad input", () => {
  it("lists a space with no real size nowhere on the plan and flags it in the findings", () => {
    const bad = buildPlanningPack({
      ...input,
      option: { ...B, spaces: [...B.spaces, { kind: "padel", name: "Odd", w: 0, d: 10 }] },
    });
    expect(pageOf<PlanPage>(bad, "plan").spaces.map((s) => s.label)).not.toContain("Odd");
    expect(
      pageOf<FindingsPage>(bad, "findings").findings.some(
        (f) => f.level === "refuse" && f.about === "Odd",
      ),
    ).toBe(true);
  });

  it("throws on figures that are not whole", () => {
    expect(() =>
      buildPlanningPack({
        ...input,
        assumptions: { ...SAMPLE_ASSUMPTIONS, weeksPerMonth: 4.5 },
      }),
    ).toThrow(RangeError);
  });
});
