import type { RunState, StepId } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { initialOnboardingView } from "../initial-view-model";

const steps: readonly StepId[] = ["language", "appearance", "notifications"];
const run = (over: Partial<RunState> = {}) => ({
  status: "in_progress" as RunState["status"],
  currentStep: null as StepId | null,
  completed: [] as readonly StepId[],
  skipped: [] as readonly StepId[],
  ...over,
});

describe("initialOnboardingView", () => {
  it("opens on the step the run is stopped on, when the app has it", () => {
    expect(initialOnboardingView("personal", run({ currentStep: "appearance" }), steps)).toEqual({
      view: { step: "appearance", dir: 1 },
      closeOutTour: false,
    });
  });
  it("falls to the next open step when the current one is not an app step", () => {
    expect(
      initialOnboardingView(
        "personal",
        run({ currentStep: "tour", completed: ["language"] }),
        steps,
      ),
    ).toEqual({ view: { step: "appearance", dir: 1 }, closeOutTour: false });
  });
  it("opens on the celebration for a completed run, without closing anything out", () => {
    expect(
      initialOnboardingView(
        "personal",
        run({ status: "complete", currentStep: "language" }),
        steps,
      ),
    ).toEqual({ view: { step: "celebrate", dir: 1 }, closeOutTour: false });
  });
  it("a personal run left on the console-only tour celebrates and closes the tour out", () => {
    const done = run({ completed: [...steps] });
    expect(initialOnboardingView("personal", done, steps)).toEqual({
      view: { step: "celebrate", dir: 1 },
      closeOutTour: true,
    });
  });
  it("does not close the tour out twice", () => {
    expect(
      initialOnboardingView("personal", run({ completed: [...steps, "tour"] }), steps).closeOutTour,
    ).toBe(false);
    expect(
      initialOnboardingView("personal", run({ completed: [...steps], skipped: ["tour"] }), steps)
        .closeOutTour,
    ).toBe(false);
  });
  it("an arrival run with every step done never closes out the tour", () => {
    const r = initialOnboardingView("arrival", run({ completed: [...steps] }), steps);
    expect(r.closeOutTour).toBe(false);
    expect(r.view).toEqual({ step: "language", dir: 1 });
  });
});
