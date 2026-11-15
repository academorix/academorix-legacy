"use client";

/**
 * The billing switch (a segmented control: two options that change the prices at once,
 * docs/standards/ui.md "Choosing a value"; React Aria toggle buttons through HeroUI Pro) and a
 * stepper for whole numbers (minus, value, plus) used by the estimator. Both show every state:
 * rest, hover (pointer devices), pressed, focus visible, selected (accent tint, its mark under the
 * label, strong weight; it keeps its tint while hovered) and disabled.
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
      className={cn(SEGMENT, className)}
      selectedKey={billing}
      size="sm"
      onSelectionChange={(k) => onChange(k === "annual" ? "annual" : "monthly")}
    >
      <Segment.Item className={SEGMENT_ITEM} id="monthly">
        {t.monthly}
      </Segment.Item>
      <Segment.Item
        aria-label={saving ? `${t.annual}, ${saving}` : t.annual}
        className={SEGMENT_ITEM}
        id="annual"
      >
        {t.annual}
        {saving && !short ? <span className="font-medium opacity-80">· {saving}</span> : null}
      </Segment.Item>
    </Segment>
  );
}

/** The segment's track: the field look (field background, its hairline edge), 2px inset. */
const SEGMENT = cn(
  "gap-0.5 rounded-(--radius) bg-field-background p-0.5 shadow-[inset_0_0_0_1px_var(--field-border)]",
  // The selected option draws its own tint; HeroUI's sliding pill is not used.
  "[&_[data-slot=segment-indicator]]:hidden!",
);

/** One option of the segment, in every state (tokens only, both themes). */
const SEGMENT_ITEM = cn(
  "h-8 w-auto gap-1.5 rounded-(--radius-sm) px-3 text-[13px] font-medium text-muted max-md:h-10",
  "transition-[color,background-color,box-shadow] duration-150 ease-out",
  // hover: one step lighter surface (HeroUI's fade is replaced)
  "hover:opacity-100 data-[hovered=true]:opacity-100",
  "data-[hovered=true]:not-data-[selected=true]:bg-surface-secondary data-[hovered=true]:not-data-[selected=true]:text-foreground",
  // pressed: one step further
  "data-[pressed=true]:not-data-[selected=true]:bg-surface-tertiary data-[pressed=true]:not-data-[selected=true]:text-foreground",
  // selected: the accent tint, its mark under the label, strong weight; it stays tinted on hover
  "data-[selected=true]:bg-accent-soft data-[selected=true]:font-semibold data-[selected=true]:text-accent-soft-foreground data-[selected=true]:shadow-[inset_0_-2px_0_var(--mark)]",
  // focus visible: the 2px ring, 2px offset
  "data-[focus-visible=true]:outline-2 data-[focus-visible=true]:outline-offset-2 data-[focus-visible=true]:outline-focus",
  // disabled: 50%, no hover
  "data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50",
);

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
