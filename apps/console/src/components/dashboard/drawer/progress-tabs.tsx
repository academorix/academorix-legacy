import { Check } from "@gravity-ui/icons";
import { Stepper } from "@heroui-pro/react/stepper";

/*
 * Progress tabs for stepped creates (≈ Medusa's ProgressTabs), on HeroUI Pro's Stepper.
 * Each step carries its own status — not-started, in-progress, completed — rather than
 * the Stepper's positional one, so going Back to fix step 1 keeps steps 2–3 completed.
 * A step can be selected once every step before it is completed.
 */

export type ProgressStatus = "not-started" | "in-progress" | "completed";

export interface ProgressStep {
  id: string;
  title: string;
  description?: string;
  status: ProgressStatus;
}

const STEPPER_STATUS: Record<ProgressStatus, "inactive" | "active" | "complete"> = {
  "not-started": "inactive",
  "in-progress": "active",
  completed: "complete",
};

const SPOKEN: Record<ProgressStatus, string> = {
  "not-started": "not started",
  "in-progress": "in progress",
  completed: "completed",
};

export function ProgressTabs({
  steps,
  current,
  onSelect,
  label = "Progress",
}: {
  steps: readonly ProgressStep[];
  current: number;
  onSelect: (index: number) => void;
  label?: string;
}) {
  const reachable = (i: number) => steps.slice(0, i).every((s) => s.status === "completed");
  return (
    <Stepper
      aria-label={label}
      className="w-full"
      currentStep={current}
      size="sm"
      onStepChange={(i) => {
        if (i !== current && reachable(i)) onSelect(i);
      }}
    >
      {steps.map((s, i) => (
        <Stepper.Step key={s.id} aria-disabled={!reachable(i) || undefined}>
          <Stepper.Indicator data-status={STEPPER_STATUS[s.status]}>
            {s.status === "completed" ? <Check aria-hidden className="size-3.5" /> : <span className="tabular-nums">{i + 1}</span>}
          </Stepper.Indicator>
          <Stepper.Content>
            <Stepper.Title>
              {s.title}
              <span className="sr-only">, {SPOKEN[s.status]}</span>
            </Stepper.Title>
            {s.description ? <Stepper.Description>{s.description}</Stepper.Description> : null}
          </Stepper.Content>
          <Stepper.Separator progress={s.status === "completed" ? 1 : 0} />
        </Stepper.Step>
      ))}
    </Stepper>
  );
}
