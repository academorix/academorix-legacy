import { Stepper } from "@heroui-pro/react/stepper";
import { Check, Circle } from "@gravity-ui/icons";
import { clsx } from "clsx";

/*
 * StepProgress — the named steps of a guided journey (onboarding) with the four step states of
 * ui.md §5 "Guided journeys": done (tick), to finish (a hollow ring and the words "to finish"),
 * current (`aria-current="step"`) and upcoming (its number). HeroUI Pro `Stepper`, read-only
 * (steps are not buttons). The Stepper alone knows only before / at / after the current step;
 * the caller's `status` (from `stepState` in the domain) decides every indicator, never the
 * position, so a step put off before the current one still shows "to finish". Colour is never
 * the only signal: each state has its own glyph, and a screen reader hears the name plus the
 * state. Names show from `sm` up; on a phone the indicators stay. `readable` sets the names in the
 * small text style (14 px; the set-up top bar, ACA-2627: never below 13 px).
 */
export type StepProgressStatus = "done" | "to_finish" | "current" | "upcoming";

export type StepProgressStep = {
  /** Stable key (step id). */
  id: string;
  label: string;
  status: StepProgressStatus;
};

const INDICATOR: Record<StepProgressStatus, string> = {
  done: "border-accent bg-accent text-accent-foreground",
  to_finish: "border-warning bg-transparent text-warning-text shadow-none",
  current: "border-mark bg-transparent text-mark shadow-none",
  upcoming: "border-separator bg-transparent text-muted shadow-none",
};

const TITLE: Record<StepProgressStatus, string> = {
  done: "text-muted",
  to_finish: "text-foreground",
  current: "font-semibold text-foreground",
  upcoming: "text-muted",
};

export function StepProgress({
  steps,
  labels,
  ariaLabel,
  className,
  readable = false,
}: {
  steps: readonly StepProgressStep[];
  /** Translated state words: said after the name, and "to finish" also shown under it. */
  labels: { done: string; toFinish: string };
  /** Leave out when a labelled landmark (`<nav aria-label>`) already names the list. */
  ariaLabel?: string;
  className?: string;
  /** Names in the small text style (14 px) instead of the Stepper's 11 px. */
  readable?: boolean;
}) {
  const current = steps.findIndex((s) => s.status === "current");
  return (
    <Stepper aria-label={ariaLabel} className={className} currentStep={current} size="sm">
      {steps.map((step, i) => {
        const next = steps[i + 1];
        return (
          <Stepper.Step key={step.id} className="min-w-0" data-state={step.status}>
            <Stepper.Indicator className={INDICATOR[step.status]}>
              {step.status === "done" ? (
                <Check aria-hidden className="size-3" />
              ) : step.status === "to_finish" ? (
                <Circle aria-hidden className="size-3" />
              ) : (
                <span aria-hidden>{i + 1}</span>
              )}
            </Stepper.Indicator>
            <Stepper.Content aria-hidden className="hidden max-w-full min-w-0 sm:flex">
              <Stepper.Title
                className={clsx(
                  "max-w-full truncate",
                  readable && "type-small",
                  readable && step.status === "current" && "font-semibold!",
                  TITLE[step.status],
                )}
              >
                {step.label}
              </Stepper.Title>
              {step.status === "to_finish" ? (
                <Stepper.Description
                  className={clsx(
                    "max-w-full truncate text-warning-text opacity-100",
                    readable && "type-caption",
                  )}
                >
                  {labels.toFinish}
                </Stepper.Description>
              ) : null}
            </Stepper.Content>
            <span className="sr-only">
              {step.label}
              {step.status === "done" ? ` — ${labels.done}` : ""}
              {step.status === "to_finish" ? ` — ${labels.toFinish}` : ""}
            </span>
            <Stepper.Separator progress={next && next.status !== "upcoming" ? 1 : 0} />
          </Stepper.Step>
        );
      })}
    </Stepper>
  );
}
