"use client";

/**
 * The hero's three state chips (board LandCoachStudioLayersP1: "Lift the layers", "Let them
 * settle", "Coach on one board"). A press shows that state of the stack: fully apart, halfway, or
 * lying flat on the editor. The state is one attribute on the stage (`data-state`); CSS turns it into
 * the pose (styles/land/coach-studio.css). The switch is instant: no entrance, scroll or eased motion
 * (owner, 15 Nov: motion comes later, in one pass for the whole site). Nothing here touches layout.
 */
import { cn } from "@heroui/styles";
import { useState, type ReactNode } from "react";

export function HeroStates({
  steps,
  stepsLabel,
  children,
}: {
  steps: readonly string[];
  stepsLabel: string;
  children: ReactNode;
}) {
  const [step, setStep] = useState(0);
  return (
    <>
      <div aria-label={stepsLabel} className="csl-steps" role="group">
        {steps.map((s, i) => (
          <button
            key={s}
            aria-pressed={step === i}
            className={cn(
              "csl-stepc transition-[background-color,color,box-shadow] duration-(--motion-quick)",
              "hover:not-aria-pressed:bg-surface-secondary hover:not-aria-pressed:text-foreground",
              "active:not-aria-pressed:bg-surface-tertiary active:scale-(--press-scale) motion-reduce:active:scale-100",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
            )}
            onClick={() => setStep(i)}
            type="button"
          >
            <b aria-hidden="true">{i + 1}</b>
            {s}
          </button>
        ))}
      </div>
      <div className="csl-drive" data-state={step}>
        {children}
      </div>
    </>
  );
}
