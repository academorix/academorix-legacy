"use client";

/**
 * The billing switch (a segmented control: two options that change the prices at once,
 * docs/standards/ui.md "Choosing a value"; React Aria toggle buttons through HeroUI Pro) and a
 * stepper for whole numbers (minus, value, plus) used by the estimator. Both are library parts and
 * bring their own states: rest, hover, pressed, focus visible, selected and disabled.
 */
import { Segment } from "@heroui-pro/react/segment";
import { Minus, Plus } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { useId } from "react";

import { fill } from "@/lib/marketing/copy";

import { useSiteCopy } from "../../util/site-copy";
import { monthsSaved, type Billing } from "./pricing-math";

export function BillingSwitch({
  billing,
  onChange,
  annualMonthsCharged,
  className,
  short,
}: {
  billing: Billing;
  onChange: (b: Billing) => void;
  annualMonthsCharged: number;
  className?: string;
  /** Leave the saving out of the label (it stays in the accessible name): the hero's picker. */
  short?: boolean;
}) {
  const t = useSiteCopy().settings.labels.pricing;
  const saved = monthsSaved(annualMonthsCharged);
  const saving =
    saved > 0 ? (saved === 1 ? t.saveOneMonth : fill(t.saveMonths, { count: saved })) : null;
  return (
    <Segment
      aria-label={t.billingPeriod}
      className={className}
      selectedKey={billing}
      size="sm"
      onSelectionChange={(k) => onChange(k === "annual" ? "annual" : "monthly")}
    >
      <Segment.Item className="w-auto" id="monthly">
        {t.monthly}
      </Segment.Item>
      <Segment.Item
        aria-label={saving ? `${t.annual}, ${saving}` : t.annual}
        className="w-auto"
        id="annual"
      >
        {t.annual}
        {saving && !short ? <span className="font-medium">· {saving}</span> : null}
      </Segment.Item>
    </Segment>
  );
}

/** A whole-number stepper: "Fewer", the value, "More". Buttons are 44 px on touch screens. */
export function Stepper({
  label,
  value,
  min,
  max,
  step,
  onChange,
  fewer,
  more,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (n: number) => void;
  fewer: string;
  more: string;
}) {
  const id = useId();
  const btn = cn(
    "inline-grid size-9 place-items-center rounded-(--radius) bg-surface-secondary text-foreground max-md:size-11 [&_svg]:size-4",
    "transition-[color,background-color,box-shadow] duration-150 ease-out",
    // hover (pointer devices), pressed (one step further, a little give), focus visible
    "enabled:hover:bg-default enabled:active:bg-surface-tertiary motion-safe:enabled:active:scale-[0.97]",
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
    // disabled: 50%, no hover or press
    "disabled:cursor-(--cursor-disabled) disabled:opacity-50",
  );
  return (
    <div className="flex min-h-11 items-center justify-between gap-4">
      <span className="text-sm" id={id}>
        {label}
      </span>
      <span aria-labelledby={id} className="flex items-center gap-2" role="group">
        <button
          aria-label={`${fewer}: ${label}`}
          className={btn}
          disabled={value <= min}
          type="button"
          onClick={() => onChange(Math.max(min, value - step))}
        >
          <Minus aria-hidden="true" />
        </button>
        <output aria-live="polite" className="min-w-9 text-center font-semibold tabular-nums">
          {value}
        </output>
        <button
          aria-label={`${more}: ${label}`}
          className={btn}
          disabled={value >= max}
          type="button"
          onClick={() => onChange(Math.min(max, value + step))}
        >
          <Plus aria-hidden="true" />
        </button>
      </span>
    </div>
  );
}
