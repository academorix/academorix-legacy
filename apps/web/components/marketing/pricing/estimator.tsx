"use client";

import { formatMoney, money, type Money } from "@academorix/domain";
import { Label, Slider } from "@heroui/react";
import { cn } from "@heroui/styles";
import { useState } from "react";

import type {
  PricingAddOn,
  PricingEstimatorSection,
  PricingPlan,
  PricingRegion,
} from "@/lib/marketing/content";

import { Badge } from "../badge";
import { CtaLink } from "../cta-link";
import { cardCls } from "../sections/shell";
import { CurrencySwitch, usePricingState } from "./controls";
import { priceIn } from "./pricing-math";

interface Quote {
  plan: PricingPlan;
  planPrice: Money;
  extraBranches: number;
  extraBranchPrice: Money | null;
  total: Money;
}

/**
 * The lowest-cost self-serve plan that fits: plan price + extra branches beyond its allowance
 * at the extra-branch add-on price. All integer minor units.
 */
function quote(
  plans: readonly PricingPlan[],
  addOn: PricingAddOn | undefined,
  athletes: number,
  branches: number,
  currency: PricingRegion["currency"],
): Quote | null {
  let best: Quote | null = null;
  for (const plan of plans) {
    if (!plan.monthly) continue;
    if (plan.maxAthletes !== null && athletes > plan.maxAthletes) continue;
    const extraBranches =
      plan.includedBranches === null ? 0 : Math.max(0, branches - plan.includedBranches);
    const extraBranchPrice = addOn?.price ? priceIn(addOn.price, currency) : null;
    if (extraBranches > 0 && !extraBranchPrice) continue;
    const planPrice = priceIn(plan.monthly, currency);
    const total = money(
      planPrice.amountMinor + extraBranches * (extraBranchPrice?.amountMinor ?? 0),
      currency,
    );
    if (!best || total.amountMinor < best.total.amountMinor) {
      best = { plan, planPrice, extraBranches, extraBranchPrice, total };
    }
  }
  return best;
}

function Range({
  config,
  value,
  onChange,
}: {
  config: PricingEstimatorSection["athletes"];
  value: number;
  onChange: (n: number) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Slider
        className="w-full"
        maxValue={config.max}
        minValue={config.min}
        step={config.step}
        value={value}
        onChange={(v) => onChange(Array.isArray(v) ? (v[0] ?? config.min) : v)}
      >
        <Label className="text-base font-semibold">{config.label}</Label>
        <Slider.Output className="type-data text-lg tabular-nums" />
        <Slider.Track>
          <Slider.Fill />
          <Slider.Thumb />
        </Slider.Track>
      </Slider>
      <div aria-hidden className="flex justify-between text-xs text-muted tabular-nums">
        <span>{config.min}</span>
        <span>{config.max}</span>
      </div>
    </div>
  );
}

export function PricingEstimator({
  section,
  plans,
  regions,
  extraBranch,
}: {
  section: PricingEstimatorSection;
  plans: readonly PricingPlan[];
  regions: readonly PricingRegion[];
  extraBranch: PricingAddOn | undefined;
}) {
  const s = usePricingState(regions[0]?.currency ?? "AED");
  const region = regions.find((r) => r.currency === s.currency) ?? regions[0];
  const [athletes, setAthletes] = useState(section.athletes.initial);
  const [branches, setBranches] = useState(section.branches.initial);
  const q = quote(plans, extraBranch, athletes, branches, s.currency);
  // Per athlete, rounded to the nearest minor unit (integer division, not a float amount).
  const perAthlete = q ? money(Math.round(q.total.amountMinor / athletes), s.currency) : null;

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.1fr]">
      <div className={cn(cardCls, "flex flex-col gap-8 p-6 md:p-8")}>
        <Range config={section.athletes} value={athletes} onChange={setAthletes} />
        <Range config={section.branches} value={branches} onChange={setBranches} />
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-separator pt-6">
          <span className="text-sm text-muted">Currency</span>
          <CurrencySwitch currency={s.currency} regions={regions} onChange={s.setCurrency} />
        </div>
      </div>

      <div
        aria-labelledby={`${section._key}-result`}
        className="dark flex flex-col gap-6 rounded-[6px] bg-background p-6 text-foreground shadow-[0_0_0_1.5px_var(--separator)] md:p-8"
        role="group"
      >
        <div className="flex items-center justify-between gap-3">
          <h3 className="type-h3" id={`${section._key}-result`}>
            Your monthly price
          </h3>
          <Badge tone="example">Estimate</Badge>
        </div>

        {q && perAthlete ? (
          <>
            <p aria-live="polite" className="flex flex-wrap items-baseline gap-x-2">
              <span className="sr-only">Estimate: </span>
              <span className="font-display text-[56px] leading-[0.9] font-black tabular-nums">
                {formatMoney(q.total)}
              </span>
              <span className="text-sm text-muted">/ month, billed monthly</span>
            </p>
            <dl className="flex flex-col gap-2 border-t border-separator pt-4 text-sm tabular-nums">
              <div className="flex justify-between gap-4">
                <dt className="text-muted">Inputs</dt>
                <dd>
                  {athletes} athletes · {branches} {branches === 1 ? "branch" : "branches"}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted">
                  {q.plan.name} plan
                  {q.plan.includedBranches !== null
                    ? ` (${q.plan.includedBranches} ${q.plan.includedBranches === 1 ? "branch" : "branches"} included)`
                    : ""}
                </dt>
                <dd>{formatMoney(q.planPrice)}</dd>
              </div>
              {q.extraBranches > 0 && q.extraBranchPrice ? (
                <div className="flex justify-between gap-4">
                  <dt className="text-muted">
                    Extra branches: {q.extraBranches} × {formatMoney(q.extraBranchPrice)}
                  </dt>
                  <dd>
                    {formatMoney(
                      money(q.extraBranches * q.extraBranchPrice.amountMinor, s.currency),
                    )}
                  </dd>
                </div>
              ) : null}
              <div className="flex justify-between gap-4 border-t border-separator pt-2 font-semibold">
                <dt>Estimated total</dt>
                <dd>{formatMoney(q.total)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted">Per athlete</dt>
                <dd>≈ {formatMoney(perAthlete)} / month</dd>
              </div>
            </dl>
            {section.cta ? (
              <CtaLink
                className="self-start"
                href={`${section.cta.href}?plan=${encodeURIComponent(q.plan.id)}`}
                variant="outline"
              >
                {section.cta.label}
              </CtaLink>
            ) : null}
          </>
        ) : (
          <div aria-live="polite" className="flex flex-col gap-3">
            <p className="type-title italic">{section.overLimit.title}</p>
            <p className="type-body text-muted">{section.overLimit.body}</p>
            <CtaLink className="self-start" href={section.overLimit.cta.href} variant="outline">
              {section.overLimit.cta.label}
            </CtaLink>
          </div>
        )}
        <p className="mt-auto text-xs text-muted">
          {section.note} {region?.taxNote}
        </p>
      </div>
    </div>
  );
}
