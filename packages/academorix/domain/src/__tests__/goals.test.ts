import { describe, expect, it } from "vitest";

import {
  autoAchieves,
  checkGoalLimit,
  checkGoalTransition,
  checkInTotal,
  computeGoalProgress,
  defaultGoalDueDate,
  EMPTY_TARGET,
  entersDueSoon,
  goalEntry,
  goalMetric,
  goalTargetSummary,
  hideGoalNumbers,
  hideHistoryNumbers,
  isPastDue,
  normalizeTarget,
  progressPct,
  validateCheckIn,
  validateCheer,
  validateGoalDraft,
  validateGoalLimit,
  wearableGoalReadings,
  type GoalTarget,
} from "../index";

const NOW = new Date("2026-10-01T12:00:00Z");
const perf = (baseline: number, target: number, direction: "higher" | "lower"): GoalTarget => ({
  ...EMPTY_TARGET,
  metricKey: "sprint_20m",
  unit: "s",
  direction,
  baseline,
  target,
});

describe("goal progress maths", () => {
  it("pct = clamp((current − baseline) / (target − baseline))", () => {
    expect(progressPct(40, 60, 50, "higher")).toBe(0.5);
    expect(progressPct(40, 60, 70, "higher")).toBe(1);
    expect(progressPct(40, 60, 30, "higher")).toBe(0);
    expect(progressPct(40, 60, null, "higher")).toBe(0);
  });

  it("handles lower-is-better (sprint times)", () => {
    expect(progressPct(3.6, 3.2, 3.4, "lower")).toBeCloseTo(0.5);
    expect(progressPct(3.6, 3.2, 3.1, "lower")).toBe(1);
    expect(progressPct(3.6, 3.2, 3.8, "lower")).toBe(0);
  });

  it("on track = pct ≥ expected linear pace − 10%", () => {
    // Window 2026-09-01 → 2026-11-01: 1 Oct is ~half-way.
    const base = {
      type: "performance" as const,
      status: "active" as const,
      startedOn: "2026-09-01",
      dueDate: "2026-11-01",
      now: NOW,
    };
    const onTrack = computeGoalProgress({
      ...base,
      target: perf(3.6, 3.2, "lower"),
      current: 3.42,
    });
    expect(onTrack.expectedPct).toBeGreaterThan(0.45);
    expect(onTrack.onTrack).toBe(true);
    expect(onTrack.pace).toBe("on_track");
    const behind = computeGoalProgress({ ...base, target: perf(3.6, 3.2, "lower"), current: 3.55 });
    expect(behind.onTrack).toBe(false);
    expect(behind.pace).toBe("behind");
  });

  it("due soon inside 7 days, overdue after the due date", () => {
    const t = perf(40, 60, "higher");
    const soon = computeGoalProgress({
      type: "performance",
      status: "active",
      target: t,
      startedOn: "2026-09-01",
      dueDate: "2026-10-05",
      current: 45,
      now: NOW,
    });
    expect(soon.daysLeft).toBe(4);
    expect(soon.pace).toBe("due_soon");
    const late = computeGoalProgress({
      type: "performance",
      status: "active",
      target: t,
      startedOn: "2026-08-01",
      dueDate: "2026-09-20",
      current: 45,
      now: NOW,
    });
    expect(late.pace).toBe("overdue");
    // Met goals are never due soon / overdue.
    expect(
      computeGoalProgress({
        type: "performance",
        status: "active",
        target: t,
        startedOn: "2026-09-01",
        dueDate: "2026-10-05",
        current: 61,
        now: NOW,
      }).pace,
    ).toBe("on_track");
  });

  it("check-in commitments count against per-week × weeks", () => {
    const t: GoalTarget = { ...EMPTY_TARGET, commitment: "checkins", target: 3 };
    expect(checkInTotal(t, "2026-09-01", "2026-09-29")).toBe(12);
    const p = computeGoalProgress({
      type: "commitment",
      status: "active",
      target: t,
      startedOn: "2026-09-01",
      dueDate: "2026-09-29",
      current: 12,
      now: NOW,
    });
    expect(p.met).toBe(true);
    expect(p.pct).toBe(1);
  });

  it("milestones are done / not done", () => {
    const base = {
      type: "milestone" as const,
      target: EMPTY_TARGET,
      startedOn: "2026-09-01",
      dueDate: "2026-12-01",
      current: null,
      now: NOW,
    };
    expect(computeGoalProgress({ ...base, status: "active" }).pct).toBe(0);
    expect(computeGoalProgress({ ...base, status: "achieved" }).pct).toBe(1);
  });

  it("auto-achievement: performance / check-ins at once, attendance at the end, milestones never", () => {
    const met = { met: true, daysLeft: 10 };
    expect(autoAchieves("performance", EMPTY_TARGET, met)).toBe(true);
    expect(autoAchieves("skill", EMPTY_TARGET, met)).toBe(true);
    expect(autoAchieves("commitment", { commitment: "checkins" }, met)).toBe(true);
    expect(autoAchieves("commitment", { commitment: "attendance" }, met)).toBe(false);
    expect(
      autoAchieves("commitment", { commitment: "attendance" }, { met: true, daysLeft: 0 }),
    ).toBe(true);
    expect(autoAchieves("milestone", EMPTY_TARGET, met)).toBe(false);
    expect(autoAchieves("performance", EMPTY_TARGET, { met: false, daysLeft: 3 })).toBe(false);
  });
});

describe("goal rules", () => {
  it("coaches create active goals; athletes and guardians of under-12s propose", () => {
    expect(goalEntry({ manage: true, self: false, guardian: false }, 15)).toMatchObject({
      status: "active",
      role: "coach",
    });
    expect(goalEntry({ manage: false, self: true, guardian: false }, 15)).toMatchObject({
      status: "proposed",
      source: "athlete",
    });
    expect(goalEntry({ manage: false, self: false, guardian: true }, 11)).toMatchObject({
      status: "proposed",
      source: "guardian",
    });
    expect(goalEntry({ manage: false, self: false, guardian: true }, 12)).toBeNull();
    expect(goalEntry({ manage: false, self: false, guardian: false }, 9)).toBeNull();
  });

  it("the active-goal limit blocks approval, not proposals", () => {
    expect(checkGoalLimit(2, 3)).toBeNull();
    expect(checkGoalLimit(3, 3)).toMatch(/limit is 3/);
    expect(validateGoalLimit(3)).toBeNull();
    expect(validateGoalLimit(0)).not.toBeNull();
    expect(validateGoalLimit(11)).not.toBeNull();
    expect(validateGoalLimit(2.5)).not.toBeNull();
  });

  it("transitions follow the state machine", () => {
    const g = (status: "proposed" | "active" | "achieved" | "missed", type = "skill" as const) => ({
      status,
      type,
    });
    expect(checkGoalTransition(g("proposed"), "approve")).toBeNull();
    expect(checkGoalTransition(g("active"), "approve")).not.toBeNull();
    expect(checkGoalTransition(g("active"), "confirm_milestone")).not.toBeNull();
    expect(
      checkGoalTransition({ status: "active", type: "milestone" }, "confirm_milestone"),
    ).toBeNull();
    expect(checkGoalTransition(g("missed"), "extend")).toBeNull();
    expect(checkGoalTransition(g("achieved"), "drop")).not.toBeNull();
    expect(checkGoalTransition(g("proposed"), "drop")).toBeNull();
  });

  it("validates drafts per type", () => {
    const today = "2026-10-01";
    const ok = validateGoalDraft(
      {
        type: "performance",
        sport: "football",
        title: "Faster 20m",
        target: perf(3.6, 3.3, "lower"),
        dueDate: "2026-12-15",
      },
      today,
    );
    expect(ok).toEqual({});
    expect(
      validateGoalDraft(
        {
          type: "performance",
          sport: "football",
          title: "Slower?",
          target: perf(3.6, 3.9, "lower"),
          dueDate: "2026-12-15",
        },
        today,
      )["target.target"],
    ).toMatch(/below the baseline/);
    const skill = validateGoalDraft(
      {
        type: "skill",
        sport: "football",
        title: "",
        target: { ...EMPTY_TARGET, attribute: "pas", baseline: 60, target: 55 },
        dueDate: "2026-09-01",
      },
      today,
    );
    expect(Object.keys(skill).sort()).toEqual(["dueDate", "target.target", "title"]);
    expect(
      validateGoalDraft(
        {
          type: "commitment",
          sport: "football",
          title: "Home drills",
          target: { ...EMPTY_TARGET, commitment: "checkins", target: 3 },
          dueDate: "2026-11-01",
        },
        today,
      ),
    ).toEqual({});
    expect(
      validateGoalDraft(
        {
          type: "milestone",
          sport: "football",
          title: "First match",
          target: EMPTY_TARGET,
          dueDate: "2026-11-01",
        },
        today,
      ),
    ).toEqual({});
  });

  it("normalises targets from the metric", () => {
    const t = normalizeTarget("performance", {
      ...EMPTY_TARGET,
      metricKey: "sprint_20m",
      target: 3.2,
    });
    expect(t).toMatchObject({ unit: "s", direction: "lower" });
    expect(goalMetric("vertical_jump")?.direction ?? "higher").toBe("higher");
    expect(
      normalizeTarget("commitment", { ...EMPTY_TARGET, commitment: "attendance", target: 90 }),
    ).toMatchObject({ baseline: 0, unit: "%" });
  });

  it("defaults the due date to the season end, or twelve weeks", () => {
    expect(defaultGoalDueDate("2027-06-30", "2026-10-01")).toBe("2027-06-30");
    expect(defaultGoalDueDate("2026-10-03", "2026-10-01")).toBe("2026-12-24");
    expect(defaultGoalDueDate(null, "2026-10-01")).toBe("2026-12-24");
  });

  it("check-ins and cheers", () => {
    const w = { startedOn: "2026-09-01", today: "2026-10-01" };
    expect(validateCheckIn({ value: null, note: " ", date: "2026-09-10" }, w)).toMatch(
      /value or a note/,
    );
    expect(validateCheckIn({ value: 3, note: null, date: "2026-10-02" }, w)).toMatch(/future/);
    expect(validateCheckIn({ value: null, note: "Did 20 min", date: "2026-10-01" }, w)).toBeNull();
    expect(validateCheer("")).not.toBeNull();
    expect(validateCheer("x".repeat(141))).not.toBeNull();
    expect(validateCheer("Proud of you!")).toBeNull();
  });

  it("the daily job's predicates", () => {
    expect(
      isPastDue({ status: "active", dueDate: "2026-09-30", achievedAt: null }, "2026-10-01"),
    ).toBe(true);
    expect(
      isPastDue({ status: "achieved", dueDate: "2026-09-30", achievedAt: null }, "2026-10-01"),
    ).toBe(false);
    expect(
      entersDueSoon({ status: "active", dueDate: "2026-10-08", achievedAt: null }, "2026-10-01"),
    ).toBe(true);
  });
});

describe("junior privacy", () => {
  it("strips raw numbers but keeps the bar", () => {
    const view = {
      id: "gol_1",
      target: perf(3.6, 3.2, "lower"),
      progress: computeGoalProgress({
        type: "performance",
        status: "active",
        target: perf(3.6, 3.2, "lower"),
        startedOn: "2026-09-01",
        dueDate: "2026-11-01",
        current: 3.4,
        now: NOW,
      }),
      numbersHidden: false,
    };
    const hidden = hideGoalNumbers(view);
    expect(hidden.numbersHidden).toBe(true);
    expect(hidden.target.baseline).toBeNull();
    expect(hidden.target.target).toBeNull();
    expect(hidden.progress.current).toBeNull();
    expect(hidden.progress.pct).toBeCloseTo(0.5);
    expect(JSON.stringify(hidden)).not.toContain("3.4");
    expect(hideHistoryNumbers([{ value: 3.4, pct: 0.5 }])).toEqual([{ value: null, pct: 0.5 }]);
    expect(goalTargetSummary("performance", hidden.target, "football")).toBeNull();
    expect(goalTargetSummary("performance", view.target, "football")).toBe(
      "20m sprint 3.6 → 3.2 s",
    );
  });
});

describe("wearable goal metrics", () => {
  it("are performance metrics with their own direction", () => {
    expect(goalMetric("wearable.top_sprint_speed")).toMatchObject({
      unit: "km/h",
      direction: "higher",
      source: "wearable",
    });
    expect(goalMetric("wearable.acceleration")?.direction).toBe("lower");
    expect(goalMetric("sprint_20m")?.source).toBe("test");
    expect(
      validateGoalDraft(
        {
          type: "performance",
          sport: "football",
          title: "Faster on the pitch",
          target: {
            ...EMPTY_TARGET,
            metricKey: "wearable.top_sprint_speed",
            baseline: 26,
            target: 29,
          },
          dueDate: "2026-12-01",
        },
        "2026-10-01",
      ),
    ).toEqual({});
  });

  it("turns a session into readings in the metric's unit, skipping missing numbers", () => {
    expect(
      wearableGoalReadings({
        maxSprintSpeedMps: 8.4,
        accelerationS: 2.345,
        maxShotSpeedMps: null,
        shotCount: 0,
      }),
    ).toEqual([
      { metricKey: "wearable.top_sprint_speed", value: 30.2 },
      { metricKey: "wearable.acceleration", value: 2.35 },
    ]);
    expect(
      wearableGoalReadings({
        maxSprintSpeedMps: 0,
        accelerationS: null,
        maxShotSpeedMps: 20,
        shotCount: 4,
      }),
    ).toEqual([
      { metricKey: "wearable.top_shot_speed", value: 72 },
      { metricKey: "wearable.shots", value: 4 },
    ]);
  });
});
