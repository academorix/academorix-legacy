import { describe, expect, it } from "vitest";

import {
  applicableSteps,
  evaluateCondition,
  JOURNEY_DEFINITIONS,
  journeyFunnel,
  journeyProgress,
  nextApplicableStep,
  stepType,
} from "../journey-engine";
import {
  arrivalStepsFor,
  JOURNEY_STEPS,
  JOURNEYS,
  journeySteps,
  newArrivalRun,
  newRun,
  reduceRun,
} from "../onboarding";
import type { Role } from "../../people/people";

const ctx = (roles: Role[] = [], permissions: string[] = []) => ({ roles, permissions });

describe("journey definitions", () => {
  it("keep the coded step order of every journey", () => {
    for (const j of JOURNEYS)
      expect(JOURNEY_DEFINITIONS[j].steps.map((s) => s.id)).toEqual([...JOURNEY_STEPS[j]]);
  });

  it("agree with arrivalStepsFor for every persona mix", () => {
    const roles: Role[] = ["parent_guardian", "athlete", "coach", "head_coach", "front_desk"];
    for (let mask = 0; mask < 1 << roles.length; mask++) {
      const held = roles.filter((_, i) => mask & (1 << i));
      for (const permissions of [[], ["reception.checkin"]])
        expect(applicableSteps("arrival", ctx(held, permissions))).toEqual(
          arrivalStepsFor({ roles: held, permissions }),
        );
    }
  });

  it("agree with journeySteps on surfaces", () => {
    for (const j of JOURNEYS)
      for (const surface of ["console", "mobile"] as const)
        expect(applicableSteps(j, { roles: [], permissions: [], surface }).length === 0).toBe(
          journeySteps(j, surface).length === 0,
        );
  });

  it("types each step", () => {
    expect(stepType("academy", "sample")).toBe("action");
    expect(stepType("personal", "language")).toBe("choice");
    expect(stepType("personal", "sample")).toBeNull();
  });
});

describe("evaluateCondition", () => {
  it("combines all / any / not", () => {
    const c = { all: [{ role: ["coach"] as Role[] }, { not: { permission: "x" } }] };
    expect(evaluateCondition(c, ctx(["coach"]))).toBe(true);
    expect(evaluateCondition(c, ctx(["coach"], ["x"]))).toBe(false);
    expect(evaluateCondition({ any: [] }, ctx())).toBe(false);
    expect(evaluateCondition({ all: [] }, ctx())).toBe(true);
  });

  it("matches surface and earlier answers (array answers by membership)", () => {
    const answers = { sports: { picked: ["football", "padel"], count: 2 } };
    expect(evaluateCondition({ surface: "mobile" }, { ...ctx(), surface: "mobile" })).toBe(true);
    expect(evaluateCondition({ surface: "mobile" }, ctx())).toBe(false);
    const on = (key: string, equals: string | number) => ({
      answer: { step: "sports" as const, key, equals },
    });
    expect(evaluateCondition(on("picked", "padel"), { ...ctx(), answers })).toBe(true);
    expect(evaluateCondition(on("picked", "tennis"), { ...ctx(), answers })).toBe(false);
    expect(evaluateCondition(on("count", 2), { ...ctx(), answers })).toBe(true);
    expect(evaluateCondition(on("count", 2), ctx())).toBe(false);
  });
});

describe("journeyProgress", () => {
  it("counts only the applicable steps", () => {
    const steps = applicableSteps("arrival", ctx(["coach"]));
    let run = newArrivalRun(arrivalStepsFor(ctx(["coach"])));
    expect(journeyProgress(run, steps)).toEqual({
      done: 0,
      total: 2,
      percent: 0,
      remaining: ["profile", "roster"],
    });
    run = reduceRun(run, { kind: "complete", stepId: "profile", answers: {} });
    expect(journeyProgress(run, steps)).toMatchObject({ done: 1, percent: 50 });
    run = reduceRun(run, { kind: "skip", stepId: "roster" });
    expect(journeyProgress(run, steps)).toMatchObject({ done: 2, percent: 100, remaining: [] });
  });

  it("is 100% with no applicable steps", () => {
    expect(journeyProgress(newRun("academy"), []).percent).toBe(100);
  });
});

describe("nextApplicableStep", () => {
  const steps = applicableSteps("personal", { ...ctx(), surface: "mobile" });
  const run = (completed: string[], skipped: string[] = []) =>
    ({ completed, skipped }) as Parameters<typeof nextApplicableStep>[0];

  it("starts at the first open step", () => {
    expect(nextApplicableStep(run([]), steps)).toBe("language");
    expect(nextApplicableStep(run(["language"], ["appearance"]), steps)).toBe("notifications");
  });

  it("moves forward from the step just left, then wraps to one left open", () => {
    expect(nextApplicableStep(run(["language", "notifications"]), steps, "notifications")).toBe(
      "preferences",
    );
    expect(
      nextApplicableStep(run(["notifications", "preferences", "security"]), steps, "security"),
    ).toBe("language");
  });

  it("is null once every applicable step is done", () => {
    expect(nextApplicableStep(run([...steps]), steps, "security")).toBeNull();
  });
});

describe("journeyFunnel", () => {
  it("counts runs and per-step outcomes, ignoring other journeys", () => {
    const fresh = newRun("personal");
    const onAppearance = reduceRun(fresh, { kind: "complete", stepId: "language", answers: {} });
    const deferred = reduceRun(onAppearance, { kind: "finish_later" });
    const done = JOURNEY_STEPS.personal.reduce(
      (r, stepId, i) =>
        reduceRun(
          r,
          i === 1 ? { kind: "skip", stepId } : { kind: "complete", stepId, answers: {} },
        ),
      fresh,
    );
    const f = journeyFunnel("personal", [fresh, onAppearance, deferred, done, newRun("academy")]);
    expect(f).toMatchObject({
      runs: 4,
      notStarted: 1,
      inProgress: 2,
      complete: 1,
      deferred: 1,
      completionRate: 25,
    });
    expect(f.steps[0]).toEqual({
      stepId: "language",
      type: "choice",
      reached: 3,
      completed: 3,
      skipped: 0,
      waiting: 0,
    });
    expect(f.steps[1]).toMatchObject({ stepId: "appearance", reached: 3, skipped: 1, waiting: 2 });
    expect(f.steps[4]).toMatchObject({ stepId: "security", reached: 1, completed: 1 });
  });

  it("is all zeros with no runs", () => {
    const f = journeyFunnel("academy", []);
    expect(f.completionRate).toBe(0);
    expect(f.steps.every((s) => s.reached === 0)).toBe(true);
  });
});
