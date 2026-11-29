import { useState, type ReactNode } from "react";

import { StepProgress, type StepProgressStep } from "@/components/platform/step-progress";
import { useT } from "@/components/i18n/i18n";

import { OverlayForm, ResourceDrawer } from "../drawer";

/*
 * A drawer in two steps: fill it in, then review what it will do (R1-63: a new price, a new
 * booking-policy version). Step one's primary goes to the review only when `check` passes; step
 * two's primary is the one that sends, and "Back" returns to step one. The review is the
 * confirmation: it says who is reached and from when, in the caller's words.
 */
export function TwoStepDrawer({
  id,
  title,
  subtitle,
  stepLabels,
  nextLabel,
  confirmLabel,
  isDirty,
  isPending,
  check,
  onConfirm,
  children,
  review,
}: {
  id: string;
  title: string;
  subtitle?: string;
  /** The two step names: the form, then the review. */
  stepLabels: readonly [string, string];
  nextLabel: string;
  confirmLabel: string;
  isDirty: boolean;
  isPending?: boolean;
  /** Runs on "next": show the field errors and return true when the form may go to review. */
  check: () => boolean;
  onConfirm: () => void | Promise<void>;
  /** Step one. */
  children: ReactNode;
  /** Step two. */
  review: ReactNode;
}) {
  const t = useT();
  const [step, setStep] = useState<0 | 1>(0);
  const steps: StepProgressStep[] = stepLabels.map((label, i) => ({
    id: String(i),
    label,
    status: i < step ? "done" : i === step ? "current" : "upcoming",
  }));
  return (
    <ResourceDrawer
      primary={{
        label: step === 0 ? nextLabel : confirmLabel,
        form: id,
        isPending,
      }}
      secondary={
        step === 1
          ? [{ label: t("console.flow.back"), variant: "ghost", onPress: () => setStep(0) }]
          : undefined
      }
      subtitle={subtitle}
      title={title}
      toolbar={
        <div className="px-4 py-2 sm:px-6">
          <StepProgress
            ariaLabel={title}
            labels={{
              done: t("console.finance.r163.step.done"),
              toFinish: t("console.finance.r163.step.toFinish"),
            }}
            steps={steps}
          />
        </div>
      }
    >
      <OverlayForm
        className="space-y-4"
        id={id}
        isDirty={isDirty}
        onSubmit={async () => {
          if (step === 0) {
            if (check()) setStep(1);
            return;
          }
          await onConfirm();
        }}
      >
        {step === 0 ? children : review}
      </OverlayForm>
    </ResourceDrawer>
  );
}
