"use client";

import { formatMoney, money } from "@academorix/domain";
import { Label, Slider } from "@heroui/react";
import { useState } from "react";

import type { RoiCalculatorSection } from "@/lib/marketing/content";

import { Badge } from "../badge";

const WEEKS_PER_MONTH = 52 / 12;

function Range({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format?: Intl.NumberFormatOptions;
  onChange: (n: number) => void;
}) {
  return (
    <Slider
      className="w-full"
      formatOptions={format}
      maxValue={max}
      minValue={min}
      step={step}
      value={value}
      onChange={(v) => onChange(Array.isArray(v) ? (v[0] ?? min) : v)}
    >
      <div className="flex items-baseline justify-between gap-3">
        <Label className="text-sm font-semibold">{label}</Label>
        <Slider.Output className="type-data text-base tabular-nums" />
      </div>
      <Slider.Track>
        <Slider.Fill />
        <Slider.Thumb />
      </Slider.Track>
    </Slider>
  );
}

/**
 * ROI calculator. Everything is an estimate from the visible assumptions — no promises.
 * Money is computed in integer minor units and shown with `formatMoney`.
 */
export function RoiCalculator({ section }: { section: RoiCalculatorSection }) {
  const [athletes, setAthletes] = useState(section.defaults.athletes);
  const [adminHours, setAdminHours] = useState(section.defaults.adminHours);
  const [overduePct, setOverduePct] = useState(section.defaults.overduePct);
  const [fee, setFee] = useState(section.defaults.monthlyFee);
  const a = section.assumptions;

  const hoursSaved = Math.round(adminHours * WEEKS_PER_MONTH * (a.adminSavedPct / 100));
  const adminSavedMinor = hoursSaved * a.hourlyCost * 100;
  const billedMinor = athletes * fee * 100;
  const overdueMinor = Math.round((billedMinor * overduePct) / 100);
  const recoveredMinor = Math.round((overdueMinor * a.overdueRecoveredPct) / 100);
  const totalMinor = adminSavedMinor + recoveredMinor;
  const m = (minor: number) => formatMoney(money(minor, a.currency));

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
      <div className="flex flex-col gap-6 rounded-[6px] bg-surface p-6 shadow-(--surface-shadow)">
        <p className="type-label text-muted">Your academy</p>
        <Range
          label="Active athletes"
          max={1500}
          min={20}
          step={10}
          value={athletes}
          onChange={setAthletes}
        />
        <Range
          format={{ style: "currency", currency: a.currency, maximumFractionDigits: 0 }}
          label="Average monthly fee per athlete"
          max={1500}
          min={100}
          step={10}
          value={fee}
          onChange={setFee}
        />
        <Range
          label="Admin hours per week"
          max={60}
          min={1}
          step={1}
          value={adminHours}
          onChange={setAdminHours}
        />
        <Range
          format={{ style: "percent", maximumFractionDigits: 0 }}
          label="Share of fees paid late"
          max={0.4}
          min={0}
          step={0.01}
          value={overduePct / 100}
          onChange={(v) => setOverduePct(Math.round(v * 100))}
        />
      </div>

      <div
        className="dark flex flex-col gap-5 rounded-[6px] bg-background p-6 text-foreground"
        aria-live="polite"
      >
        <div className="flex items-center justify-between gap-3">
          <p className="type-label text-mark">Estimated each month</p>
          <Badge tone="example">Estimate</Badge>
        </div>
        <div>
          <p className="font-display text-[clamp(3rem,9vw,4.5rem)] leading-[0.85] font-black italic tabular-nums">
            {m(totalMinor)}
          </p>
          <p className="mt-2 text-sm text-muted">in admin time and late fees, estimated</p>
        </div>
        <dl className="grid grid-cols-2 gap-3">
          <div className="rounded-[6px] bg-surface p-4">
            <dt className="text-sm text-muted">Admin hours back</dt>
            <dd className="type-data text-2xl font-semibold">{hoursSaved} h</dd>
            <dd className="text-xs text-muted">≈ {m(adminSavedMinor)}</dd>
          </div>
          <div className="rounded-[6px] bg-surface p-4">
            <dt className="text-sm text-muted">Late fees recovered</dt>
            <dd className="type-data text-2xl font-semibold">{m(recoveredMinor)}</dd>
            <dd className="text-xs text-muted">of {m(overdueMinor)} late now</dd>
          </div>
        </dl>
        <div className="flex flex-col gap-1 border-t border-separator pt-4 text-xs text-muted">
          <p className="font-semibold text-foreground">Assumptions</p>
          <p>
            {a.adminSavedPct}% of admin time saved by self-serve RSVP, offline registers and
            automatic reminders; admin time costed at {m(a.hourlyCost * 100)} per hour;{" "}
            {a.overdueRecoveredPct}% of late fees recovered by automatic reminders and card-on-file.{" "}
            {WEEKS_PER_MONTH.toFixed(2)} weeks per month.
          </p>
          <p>{section.note}</p>
        </div>
      </div>
    </div>
  );
}
