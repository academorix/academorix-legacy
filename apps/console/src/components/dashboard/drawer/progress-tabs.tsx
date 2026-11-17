import { Check } from "@gravity-ui/icons";
import { Stepper } from "@heroui-pro/react/stepper";
import { useT } from "@/lib/i18n";
import { useMediaQuery } from "../crud/use-media-query";
import { MARK_CORNER } from "@/components/platform/mark";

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

const SPOKEN = {
  "not-started": "console.drawer.step.notStarted",
  "in-progress": "console.drawer.step.inProgress",
  completed: "console.drawer.step.completed",
} as const;

export function ProgressTabs({
  steps,
  current,
  onSelect,
  label,
}: {
  steps: readonly ProgressStep[];
  current: number;
  onSelect: (index: number) => void;
  label?: string;
}) {
  const t = useT();
  label ??= t("console.drawer.progress");
  const reachable = (i: number) => steps.slice(0, i).every((s) => s.status === "completed");
  const phone = !useMediaQuery("(min-width: 640px)");
  if (phone) {
    // Phones: "Step 2 of 6 · Windows" + a progress bar instead of the full stepper.
    const done = steps.filter((s) => s.status === "completed").length;
    return (
      <div aria-label={label} className="w-full space-y-1.5" role="group">
        <p className="flex items-baseline justify-between gap-2 type-small">
          <span className="font-semibold tabular-nums">
            {t("console.drawer.step.of", { n: current + 1, total: steps.length })}
          </span>
          <span className="truncate text-muted">{steps[current]?.title}</span>
        </p>
        <div
          aria-label={t("console.drawer.step.doneOf", { done, total: steps.length })}
          aria-valuemax={steps.length}
          aria-valuemin={0}
          aria-valuenow={Math.max(done, current)}
          className="h-1.5 overflow-hidden bg-surface-secondary"
          role="progressbar"
          style={MARK_CORNER}
        >
          <div
            className="h-full bg-accent transition-[width] duration-300"
            style={{ ...MARK_CORNER, width: `${((current + 1) / steps.length) * 100}%` }}
          />
        </div>
      </div>
    );
  }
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
            {s.status === "completed" ? (
              <Check aria-hidden className="size-3.5" />
            ) : (
              <span className="tabular-nums">{i + 1}</span>
            )}
          </Stepper.Indicator>
          <Stepper.Content>
            <Stepper.Title>
              {s.title}
              <span className="sr-only">, {t(SPOKEN[s.status])}</span>
            </Stepper.Title>
            {s.description ? <Stepper.Description>{s.description}</Stepper.Description> : null}
          </Stepper.Content>
          <Stepper.Separator progress={s.status === "completed" ? 1 : 0} />
        </Stepper.Step>
      ))}
    </Stepper>
  );
}
