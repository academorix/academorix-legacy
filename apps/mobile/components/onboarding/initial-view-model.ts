import { nextApplicableStep, type RunState, type StepId } from "@academorix/domain";

export type OnboardingView = { step: StepId | "celebrate"; dir: 1 | -1 };

/**
 * Where the journey opens, decided once when the run first arrives. A personal run stopped on
 * the console-only tour has nothing left for the app: it opens on the celebration and the tour
 * is closed out as not shown (`closeOutTour`, done by the caller as a side effect, never here).
 */
export function initialOnboardingView(
  journey: "personal" | "arrival",
  run: Pick<RunState, "status" | "currentStep" | "completed" | "skipped">,
  steps: readonly StepId[],
): { view: OnboardingView; closeOutTour: boolean } {
  const at = run.currentStep;
  if (
    journey === "personal" &&
    run.status !== "complete" &&
    nextApplicableStep(run, steps) === null
  ) {
    return {
      view: { step: "celebrate", dir: 1 },
      closeOutTour: !run.completed.includes("tour") && !run.skipped.includes("tour"),
    };
  }
  return {
    view: {
      step:
        run.status === "complete"
          ? "celebrate"
          : at && steps.includes(at)
            ? at
            : (nextApplicableStep(run, steps) ?? steps[0]!),
      dir: 1,
    },
    closeOutTour: false,
  };
}
