"use client";

import { money } from "@academorix/domain";
import { Label, Slider } from "@heroui/react";
import { cn } from "@heroui/styles";
import { useState } from "react";
import { formatPrice } from "@/lib/marketing/money";

import type { PricingEstimatorSection, PricingPlan, PricingRegion } from "@/lib/marketing/content";

import { fill } from "@/lib/marketing/copy";

import { useSiteCopy } from "../../site/site-copy";
import { Badge } from "../badge";
import { CtaLink } from "../cta-link";
import { cardCls } from "../sections/shell";
import { CurrencyHint } from "../preferences/currency-hint";
import { usePricingState } from "./controls";
import { priceIn, quote } from "./pricing-math";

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
}: {
  section: PricingEstimatorSection;
  plans: readonly PricingPlan[];
  regions: readonly PricingRegion[];
}) {
  const s = usePricingState(regions);
  const { settings, locale } = useSiteCopy();
  const { labels } = settings;
  const t = labels.pricing;
  const branchWord = (n: number) =>
    n === 1 ? t.branchOne : fill(t.branchMany, { count: n }, locale);
  const { region } = s;
  const [athletes, setAthletes] = useState(section.athletes.initial);
  const [branches, setBranches] = useState(section.branches.initial);
  const q = quote(plans, athletes, branches, s.billing, s.currency);
  // The plan priced with the academy (Enterprise), for the over-limit "From …" line.
  const custom = plans.find((p) => !p.monthly && p.fromPrice);
  // Per athlete, rounded to the nearest minor unit (integer division, not a float amount).
  const perAthlete = q ? money(Math.round(q.total.amountMinor / athletes), s.currency) : null;

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.1fr]">
      <div className={cn(cardCls, "flex flex-col gap-8 p-6 md:p-8")}>
        <Range config={section.athletes} value={athletes} onChange={setAthletes} />
        <Range config={section.branches} value={branches} onChange={setBranches} />
        <CurrencyHint className="border-t border-separator pt-6" currency={s.currency} />
      </div>

      <div
        aria-labelledby={`${section._key}-result`}
        className="dark flex flex-col gap-6 rounded-[6px] bg-background p-6 text-foreground shadow-[0_0_0_1.5px_var(--separator)] md:p-8"
        role="group"
      >
        <div className="flex items-center justify-between gap-3">
          <h3 className="type-h3" id={`${section._key}-result`}>
            {t.yourMonthlyPrice}
          </h3>
          <Badge tone="example">{labels.common.estimate}</Badge>
        </div>

        {q && perAthlete ? (
          <>
            <p aria-live="polite" className="flex flex-wrap items-baseline gap-x-2">
              <span className="sr-only">{t.estimateSr} </span>
              <span className="font-display text-[56px] leading-[0.9] font-black tabular-nums">
                {formatPrice(q.total, locale)}
              </span>
              <span className="text-sm text-muted">
                {s.billing === "annual" ? t.perMonthBilledYearly : t.perMonthBilledMonthly}
              </span>
            </p>
            <dl className="flex flex-col gap-2 border-t border-separator pt-4 text-sm tabular-nums">
              <div className="flex justify-between gap-4">
                <dt className="text-muted">{t.inputs}</dt>
                <dd>{fill(t.athletesBranches, { athletes, branches: branchWord(branches) })}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted">
                  {fill(t.planLine, { plan: q.plan.name })}
                  {q.plan.includedAthletes !== null
                    ? ` ${fill(t.athletesIncluded, { count: q.plan.includedAthletes }, locale)}`
                    : ""}
                </dt>
                <dd>{formatPrice(q.planPrice, locale)}</dd>
              </div>
              {q.extraAthletes > 0 && q.extraAthletePrice ? (
                <div className="flex justify-between gap-4">
                  <dt className="text-muted">
                    {fill(
                      t.extraAthletes,
                      { count: q.extraAthletes, price: formatPrice(q.extraAthletePrice, locale) },
                      locale,
                    )}
                  </dt>
                  <dd>
                    {formatPrice(
                      money(q.extraAthletes * q.extraAthletePrice.amountMinor, s.currency),
                      locale,
                    )}
                  </dd>
                </div>
              ) : null}
              <div className="flex justify-between gap-4 border-t border-separator pt-2 font-semibold">
                <dt>{t.estimatedTotal}</dt>
                <dd>{formatPrice(q.total, locale)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted">{t.perAthlete}</dt>
                <dd>{fill(t.perAthleteValue, { price: formatPrice(perAthlete, locale) })}</dd>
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
            {custom?.fromPrice ? (
              <p className="type-data text-lg tabular-nums">
                {custom.name}:{" "}
                {fill(t.fromPerMonth, {
                  price: formatPrice(priceIn(custom.fromPrice, s.currency), locale),
                })}
              </p>
            ) : null}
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
