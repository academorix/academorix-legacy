"use client";

/**
 * The billing switch (a segmented control: two options that change the prices at once,
 * apps/academorix/help/src/internal/standards/ui.md "Choosing a value"; React Aria toggle buttons through HeroUI Pro) and a
 * stepper for whole numbers (minus, value, plus) used by the estimator. Both are library parts and
 * bring their own states: rest, hover, pressed, focus visible, selected and disabled.
 */
import { Segment } from "@heroui-pro/react/segment";
import { Minus, Plus } from "@gravity-ui/icons";
import { NumberField } from "@heroui/react";
import { useId } from "react";

import { fill } from "@/src/constants/marketing/copy.constant";

import { useSiteCopy } from "#components/land/util/site-copy";
import { SliderLocale } from "#components/land/util/slider-locale";
import { monthsSaved, type Billing } from "./pricing-math";
import { typedCount } from "./typed-count";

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

/**
 * A whole-number stepper: "Fewer", the value, "More" (the library's NumberField: a well with two flat
 * buttons; typing a number works too). Latin digits on every page (`SliderLocale`).
 */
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
  return (
    <div className="flex min-h-11 items-center justify-between gap-4">
      <span className="text-sm" id={id}>
        {label}
      </span>
      <SliderLocale>
        <NumberField
          aria-labelledby={id}
          maxValue={max}
          minValue={min}
          step={step}
          value={value}
          onChange={(n) => {
            if (Number.isFinite(n)) onChange(n);
          }}
        >
          <NumberField.Group className="w-36 max-md:h-11">
            <NumberField.DecrementButton aria-label={`${fewer}: ${label}`}>
              <Minus aria-hidden="true" />
            </NumberField.DecrementButton>
            {/* The price follows the digits as they are typed (follow-up 16): a whole number inside the
                range and on the step is applied at once; anything else waits for Enter or leaving the
                field, where the library rounds it. */}
            <NumberField.Input
              className="text-center"
              onInput={(e) => {
                const n = typedCount(e.currentTarget.value, min, max, step);
                if (n !== null && n !== value) onChange(n);
              }}
            />
            <NumberField.IncrementButton aria-label={`${more}: ${label}`}>
              <Plus aria-hidden="true" />
            </NumberField.IncrementButton>
          </NumberField.Group>
        </NumberField>
      </SliderLocale>
    </div>
  );
}
