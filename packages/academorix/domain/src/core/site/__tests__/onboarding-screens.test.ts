import { describe, expect, it } from "vitest";

import {
  CONSOLE_PERSONAL_SCREENS,
  CONSOLE_UNASKED_PERSONAL_STEPS,
  NOT_ASKED_ON_CONSOLE,
  PERSONAL_STEPS,
  newRun,
  openSteps,
  reduceRun,
  screenFor,
  screenProgress,
  screenSettled,
  screenState,
  type RunState,
  type StepId,
} from "../../onboarding/onboarding";

/* The console's personal set-up (ACA-2627, board OnbStaff): three screens over the run's steps. */

const run = (over: Partial<RunState> = {}): RunState => ({ ...newRun("personal"), ...over });

describe("console personal screens", () => {
  it("are profile, sign-in safety and the tour, anchored on their first step", () => {
    expect(CONSOLE_PERSONAL_SCREENS.map((s) => s.key)).toEqual(["profile", "security", "tour"]);
    expect(CONSOLE_PERSONAL_SCREENS.map((s) => s.steps[0])).toEqual([
      "language",
      "security",
      "tour",
    ]);
  });

  it("together with the unasked steps cover every personal step exactly once", () => {
    const covered: StepId[] = [
      ...CONSOLE_PERSONAL_SCREENS.flatMap((s) => [...s.steps]),
      ...CONSOLE_UNASKED_PERSONAL_STEPS,
    ];
    expect([...covered].sort()).toEqual([...PERSONAL_STEPS].sort());
    expect(new Set(covered).size).toBe(covered.length);
  });

  it("closes the unasked steps with answers that say nothing was chosen", () => {
    expect(NOT_ASKED_ON_CONSOLE).toEqual({ asked: false, surface: "console" });
    expect(CONSOLE_UNASKED_PERSONAL_STEPS).toEqual(["notifications", "preferences"]);
  });

  it("completes the run once every screen and the unasked steps are recorded", () => {
    let r = run();
    for (const id of ["language", "appearance"] as const)
      r = reduceRun(r, { kind: "complete", stepId: id, answers: { locale: "en", mode: "dark" } });
    for (const id of CONSOLE_UNASKED_PERSONAL_STEPS)
      r = reduceRun(r, { kind: "complete", stepId: id, answers: NOT_ASKED_ON_CONSOLE });
    expect(r.status).toBe("in_progress");
    r = reduceRun(r, { kind: "skip", stepId: "security" });
    r = reduceRun(r, { kind: "complete", stepId: "tour", answers: { shown: true } });
    expect(r.status).toBe("complete");
  });
});

describe("openSteps and screenSettled", () => {
  it("lists the steps neither completed nor skipped", () => {
    const r = run({ completed: ["language"], skipped: ["security"] });
    expect(openSteps(r, ["language", "appearance", "security"])).toEqual(["appearance"]);
  });

  it("settles a screen only when all its steps are completed or skipped", () => {
    expect(screenSettled(run({ completed: ["language"] }), ["language", "appearance"])).toBe(false);
    expect(
      screenSettled(run({ completed: ["language"], skipped: ["appearance"] }), [
        "language",
        "appearance",
      ]),
    ).toBe(true);
  });
});

describe("screenState", () => {
  const profile = ["language", "appearance"] as const;

  it("is current while on screen, whatever its steps say", () => {
    expect(screenState(run({ completed: [...profile] }), profile, {}, true)).toBe("current");
  });

  it("is done when every step is done", () => {
    expect(screenState(run({ completed: [...profile] }), profile)).toBe("done");
  });

  it("is to finish when any step was put off", () => {
    expect(screenState(run({ completed: ["language"], skipped: ["appearance"] }), profile)).toBe(
      "to_finish",
    );
  });

  it("is upcoming when not reached or only partly answered", () => {
    expect(screenState(run(), profile)).toBe("upcoming");
    expect(screenState(run({ completed: ["language"] }), profile)).toBe("upcoming");
  });

  it("reads live facts for security: enrolled now clears a step put off", () => {
    const r = run({ skipped: ["security"] });
    expect(screenState(r, ["security"])).toBe("to_finish");
    expect(screenState(r, ["security"], { securityEnrolled: true })).toBe("done");
  });

  it("is never done with no steps", () => {
    expect(screenState(run(), [])).toBe("upcoming");
  });
});

describe("screenFor", () => {
  it("finds the screen holding the step", () => {
    expect(screenFor(CONSOLE_PERSONAL_SCREENS, run(), "appearance")?.key).toBe("profile");
    expect(screenFor(CONSOLE_PERSONAL_SCREENS, run(), "tour")?.key).toBe("tour");
  });

  it("lands an older run on its first unsettled screen when the step is not on one", () => {
    // A run begun before ACA-2627 stopped on notifications after language and appearance.
    const r = run({ completed: ["language", "appearance"] });
    expect(screenFor(CONSOLE_PERSONAL_SCREENS, r, "notifications")?.key).toBe("security");
  });

  it("falls back to the first screen when everything is settled or nothing is known", () => {
    const all: StepId[] = [...PERSONAL_STEPS];
    expect(screenFor(CONSOLE_PERSONAL_SCREENS, run({ completed: all }), null)?.key).toBe("profile");
    expect(screenFor([], run(), "language")).toBeNull();
  });
});

describe("screenProgress", () => {
  it("counts screens, not steps", () => {
    const r = run({
      completed: ["language", "appearance", "notifications", "preferences"],
      skipped: ["security"],
    });
    expect(screenProgress(r, CONSOLE_PERSONAL_SCREENS)).toEqual({
      done: 1,
      toFinish: 1,
      upcoming: 1,
      total: 3,
    });
    expect(screenProgress(r, CONSOLE_PERSONAL_SCREENS, { securityEnrolled: true })).toEqual({
      done: 2,
      toFinish: 0,
      upcoming: 1,
      total: 3,
    });
  });
});
