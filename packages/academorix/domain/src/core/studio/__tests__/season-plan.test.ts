import { describe, expect, it } from "vitest";

import {
  seasonCopyWeek,
  emptySeasonPlan,
  seasonLocalDay,
  seasonMonday,
  nextSeasonPhaseId,
  seasonPhaseOfWeek,
  seasonPhaseProblem,
  readSeasonPlanContent,
  seasonPlanKey,
  seasonPlanWeeks,
  seasonFromLastSeason,
  seasonFromUnits,
  seasonGrid,
  seasonWeekday,
  seasonWeekOf,
  seasonWeekProblem,
  seasonWithoutPhase,
  seasonWithPhase,
  seasonWithWeek,
  type SeasonPlanContent,
} from "../season-plan";

/*
 * The season plan's rules (StudioSeason, StudioSeasonEdit): Monday-first weeks, a week in one
 * phase, a theme and a note per week, copy a week, start from a curriculum or last season.
 * Pure — no Encore.
 */

// Term 1 of the design: 31 Aug to 13 Dec 2026 (a Monday to a Sunday).
const WEEKS = seasonPlanWeeks("2026-08-31", "2026-12-13");

const phase = (id: string, name: string, firstWeek: string, lastWeek: string) => ({
  id,
  name,
  firstWeek,
  lastWeek,
});

describe("season weeks", () => {
  it("runs Monday to Monday from the week holding the start to the one holding the end", () => {
    expect(WEEKS[0]).toBe("2026-08-31");
    expect(WEEKS.at(-1)).toBe("2026-12-07");
    expect(WEEKS).toHaveLength(15);
    expect(seasonPlanWeeks("2026-09-02", "2026-09-03")).toEqual(["2026-08-31"]);
  });

  it("is empty for dates that end before they start or aren't dates", () => {
    expect(seasonPlanWeeks("2026-12-13", "2026-08-31")).toEqual([]);
    expect(seasonPlanWeeks("2026-02-30", "2026-03-31")).toEqual([]);
  });

  it("finds Monday, and the academy-local week and weekday of a session", () => {
    expect(seasonMonday("2026-11-29")).toBe("2026-11-23");
    expect(seasonMonday("2026-11-23")).toBe("2026-11-23");
    // Monday 01:00 in Dubai is still Sunday in UTC: the session belongs to Monday's week.
    expect(seasonLocalDay("2026-11-22T21:00:00Z", "Asia/Dubai")).toBe("2026-11-23");
    expect(seasonWeekOf("2026-11-22T21:00:00Z", "Asia/Dubai")).toBe("2026-11-23");
    expect(seasonWeekOf("2026-11-22T21:00:00Z", "UTC")).toBe("2026-11-16");
    expect(seasonWeekday("2026-11-24T12:30:00Z", "Asia/Dubai")).toBe(1);
  });
});

describe("phases", () => {
  const pressing = phase("ph1", "Pressing and transitions", "2026-11-02", "2026-11-23");
  const festival = phase("ph2", "Festival and review", "2026-11-30", "2026-12-07");
  const plan = seasonWithPhase(seasonWithPhase(emptySeasonPlan(), festival), pressing);

  it("keeps phases in week order and finds a week's phase", () => {
    expect(plan.phases.map((p) => p.id)).toEqual(["ph1", "ph2"]);
    expect(seasonPhaseOfWeek(plan, "2026-11-16")?.name).toBe("Pressing and transitions");
    expect(seasonPhaseOfWeek(plan, "2026-10-26")).toBeNull();
  });

  it("refuses a phase that runs into another: a week sits in one phase", () => {
    const longer = { ...pressing, lastWeek: "2026-11-30" };
    expect(seasonPhaseProblem(plan, WEEKS, longer)).toMatchObject({
      code: "overlap",
      phaseId: "ph2",
    });
    expect(seasonPhaseProblem(plan, WEEKS, pressing)).toBeNull();
  });

  it("refuses weeks outside the season, a backwards run and an empty or long name", () => {
    expect(
      seasonPhaseProblem(plan, WEEKS, phase("x", "Rest", "2026-12-14", "2026-12-14")),
    ).toMatchObject({
      code: "outside",
    });
    expect(
      seasonPhaseProblem(plan, WEEKS, phase("x", "Rest", "2026-10-26", "2026-10-19")),
    ).toMatchObject({ code: "invalid" });
    expect(
      seasonPhaseProblem(plan, WEEKS, phase("x", "  ", "2026-10-19", "2026-10-19")),
    ).toMatchObject({
      code: "invalid",
    });
    expect(
      seasonPhaseProblem(plan, WEEKS, phase("x", "y".repeat(41), "2026-10-19", "2026-10-19")),
    ).toMatchObject({ code: "invalid" });
  });

  it("gives a new phase a fresh id, and a removed phase leaves its weeks' themes", () => {
    expect(nextSeasonPhaseId(plan)).toBe("ph3");
    const themed = seasonWithWeek(plan, "2026-11-09", { theme: "Pressing triggers", note: "" });
    const removed = seasonWithoutPhase(themed, "ph1");
    expect(removed.phases.map((p) => p.id)).toEqual(["ph2"]);
    expect(removed.weeks["2026-11-09"]?.theme).toBe("Pressing triggers");
  });
});

describe("week themes and notes", () => {
  it("sets, trims and clears a week", () => {
    let c = seasonWithWeek(emptySeasonPlan(), "2026-11-16", {
      theme: " Press in pairs ",
      note: "",
    });
    expect(c.weeks["2026-11-16"]).toEqual({ theme: "Press in pairs", note: "" });
    c = seasonWithWeek(c, "2026-11-16", { theme: "", note: " " });
    expect(c.weeks).toEqual({});
  });

  it("refuses a week outside the season and a theme or note that is too long", () => {
    expect(seasonWeekProblem(WEEKS, "2026-12-14", { theme: "Rest", note: "" })?.code).toBe(
      "outside",
    );
    expect(seasonWeekProblem(WEEKS, "2026-11-16", { theme: "x".repeat(61), note: "" })?.code).toBe(
      "invalid",
    );
    expect(seasonWeekProblem(WEEKS, "2026-11-16", { theme: "", note: "x".repeat(121) })?.code).toBe(
      "invalid",
    );
    expect(
      seasonWeekProblem(WEEKS, "2026-11-16", { theme: "Press", note: "Short week" }),
    ).toBeNull();
  });

  it("copies a week's theme and note to other weeks, never onto itself", () => {
    const c = seasonWithWeek(emptySeasonPlan(), "2026-11-16", {
      theme: "Press in pairs",
      note: "Match Sat, Thu light",
    });
    const out = seasonCopyWeek(c, "2026-11-16", ["2026-11-23", "2026-11-30", "2026-11-16"]);
    expect(Object.keys(out.weeks).sort()).toEqual(["2026-11-16", "2026-11-23", "2026-11-30"]);
    expect(out.weeks["2026-11-30"]).toEqual({
      theme: "Press in pairs",
      note: "Match Sat, Thu light",
    });
  });
});

describe("starting a season plan", () => {
  it("from a curriculum: one unit a week, from the first week", () => {
    const c = seasonFromUnits(WEEKS, [{ title: "Dribbling" }, { title: "Passing" }]);
    expect(c.weeks).toEqual({
      "2026-08-31": { theme: "Dribbling", note: "" },
      "2026-09-07": { theme: "Passing", note: "" },
    });
    expect(c.phases).toEqual([]);
  });

  it("from last season: the same weeks again, by their place in the season", () => {
    const prevWeeks = seasonPlanWeeks("2025-09-01", "2025-12-14");
    const prev: SeasonPlanContent = {
      phases: [phase("ph1", "Possession", "2025-09-01", "2025-09-22")],
      weeks: { "2025-09-08": { theme: "Switch the play", note: "Two new players" } },
    };
    const c = seasonFromLastSeason(prev, prevWeeks, WEEKS);
    expect(c.phases).toEqual([phase("ph1", "Possession", "2026-08-31", "2026-09-21")]);
    expect(c.weeks).toEqual({
      "2026-09-07": { theme: "Switch the play", note: "Two new players" },
    });
  });
});

describe("reading what is stored", () => {
  it("drops anything that isn't a phase or a dated week", () => {
    expect(
      readSeasonPlanContent({
        phases: [phase("ph1", "A", "2026-11-02", "2026-11-09"), { id: 1 }, "x"],
        weeks: { "2026-11-02": { theme: "T", note: 3 }, nope: { theme: "x" } },
      }),
    ).toEqual({
      phases: [phase("ph1", "A", "2026-11-02", "2026-11-09")],
      weeks: { "2026-11-02": { theme: "T", note: "" } },
    });
    expect(readSeasonPlanContent(null)).toEqual(emptySeasonPlan());
  });

  it("keys a plan by the season, or by its dates when Schedule has no season record", () => {
    expect(seasonPlanKey({ seasonId: "sea_1", startsOn: "2026-08-31" })).toBe("sea_1");
    expect(seasonPlanKey({ seasonId: null, startsOn: "2026-08-31" })).toBe("dates:2026-08-31");
    expect(seasonPlanKey({ seasonId: "", startsOn: "2026-08-31" })).toBe("dates:2026-08-31");
  });
});

describe("the season grid", () => {
  const plan = seasonWithWeek(
    seasonWithPhase(emptySeasonPlan(), phase("ph1", "Pressing", "2026-11-16", "2026-11-23")),
    "2026-11-23",
    { theme: "Press in pairs", note: "Match Sat" },
  );
  const sessions = [
    // Sunday 23:00 UTC is Monday in Dubai: the session belongs to the week of 23 Nov.
    {
      id: "evt_2",
      title: "Training",
      kind: "training",
      startsAt: "2026-11-22T21:00:00Z",
      endsAt: "2026-11-22T22:30:00Z",
    },
    {
      id: "evt_1",
      title: "Training",
      kind: "training",
      startsAt: "2026-11-17T14:00:00Z",
      endsAt: "2026-11-17T15:30:00Z",
    },
    {
      id: "evt_9",
      title: "Next season",
      kind: "training",
      startsAt: "2027-02-01T14:00:00Z",
      endsAt: "2027-02-01T15:00:00Z",
    },
  ];
  const plans = [
    {
      id: "spl_1",
      title: "Pressing triggers",
      startsAt: "2026-11-22T21:00:00Z",
      minutes: 75,
      load: 240,
    },
    { id: "spl_2", title: "Rondo", startsAt: "2026-11-24T14:00:00Z", minutes: 60, load: 150 },
  ];

  it("places sessions and plans by the academy-local week and day, with the week's phase and theme", () => {
    const breaks = [
      {
        id: "brk_1",
        kind: "public_holiday",
        name: "National Day",
        startsOn: "2026-12-02",
        endsOn: "2026-12-03",
        closed: true,
      },
      {
        id: "brk_2",
        kind: "term_break",
        name: "Half term",
        startsOn: "2026-10-25",
        endsOn: "2026-11-02",
        closed: false,
      },
    ];
    const grid = seasonGrid(plan, WEEKS, "Asia/Dubai", sessions, plans, breaks);
    expect(grid.find((w) => w.week === "2026-11-30")?.breaks.map((b) => b.id)).toEqual(["brk_1"]);
    // A break from Sunday to Monday touches both weeks.
    expect(grid.find((w) => w.week === "2026-10-19")?.breaks.map((b) => b.id)).toEqual(["brk_2"]);
    expect(grid.find((w) => w.week === "2026-10-26")?.breaks.map((b) => b.id)).toEqual(["brk_2"]);
    expect(grid.find((w) => w.week === "2026-11-02")?.breaks.map((b) => b.id)).toEqual(["brk_2"]);
    expect(grid.find((w) => w.week === "2026-11-09")?.breaks).toEqual([]);
    expect(grid).toHaveLength(WEEKS.length);
    const w23 = grid.find((w) => w.week === "2026-11-23");
    expect(w23).toMatchObject({
      phaseId: "ph1",
      theme: "Press in pairs",
      note: "Match Sat",
      minutes: 135,
      load: 390,
    });
    expect(w23?.sessions.map((s) => [s.id, s.weekday])).toEqual([["evt_2", 0]]);
    expect(w23?.plans.map((p) => [p.id, p.weekday])).toEqual([
      ["spl_1", 0],
      ["spl_2", 1],
    ]);
    const w16 = grid.find((w) => w.week === "2026-11-16");
    expect(w16?.sessions.map((s) => s.id)).toEqual(["evt_1"]);
    expect(w16).toMatchObject({ phaseId: "ph1", theme: "", minutes: 0, load: 0 });
    expect(grid.flatMap((w) => w.sessions.map((s) => s.id))).not.toContain("evt_9");
    expect(grid[0]).toMatchObject({ index: 0, week: "2026-08-31", phaseId: null });
  });
});
