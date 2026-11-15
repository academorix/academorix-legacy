"use client";

/**
 * The estimator: athletes on a slider, branches and staff logins on steppers, the billing period;
 * the result is the lowest-cost self-serve plan that fits (`quote`, integer minor units), with the
 * next plan's price for the same academy. Extra athletes are not billed yet, so a plan fits only up
 * to its athletes (and the tolerance `quote` allows).
 */
import { money } from "@academorix/domain";
import { Label, Slider } from "@heroui/react";
import { useState } from "react";

import type { PricingEstimatorSection, PricingPlan, PricingRegion } from "@/lib/marketing/content";
import { fill } from "@/lib/marketing/copy";

import { More, Status } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { useSiteCopy } from "../../util/site-copy";
import { formatPrice } from "./format";
import { BillingSwitch, Stepper } from "./controls";
import { billed, formatFee, priceIn, quote } from "./pricing-math";
import { usePricing } from "./state";

/** `href` with `?plan=<id>` (or `&plan=` when it already has a query). */
const withPlan = (href: string, plan: string) =>
  `${href}${href.includes("?") ? "&" : "?"}plan=${encodeURIComponent(plan)}`;

export function PricingEstimator({
  section,
  plans,
  regions,
  annualMonthsCharged,
}: {
  section: PricingEstimatorSection;
  plans: readonly PricingPlan[];
  regions: readonly PricingRegion[];
  annualMonthsCharged: number;
}) {
  const s = usePricing(regions);
  const { labels } = useSiteCopy().settings;
  const land = section.land;
  const [athletes, setAthletes] = useState(section.athletes.initial);
  const [branches, setBranches] = useState(section.branches.initial);
  const [staff, setStaff] = useState(land?.staff.initial ?? 1);
  // A plan fits only up to its staff logins (extra logins are not on sale yet).
  const fitting = plans.filter((p) => !land || p.staffLogins === null || staff <= p.staffLogins);
  const q = quote(fitting, athletes, branches, s.billing, s.currency);
  const custom = plans.find((p) => !p.monthly && p.fromPrice);
  const perAthlete = q ? money(Math.round(q.total.amountMinor / athletes), s.currency) : null;
  // The next self-serve plan up, priced for the same academy.
  const next = q
    ? plans.slice(plans.indexOf(q.plan) + 1).find((p) => billed(p, s.billing, s.currency))
    : undefined;
  const nextPrice = next ? billed(next, s.billing, s.currency) : null;

  return (
    <div className="grid items-start gap-6 min-[1100px]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
      <form
        aria-label={section.title}
        className="ld-form gap-6!"
        onSubmit={(e) => e.preventDefault()}
      >
        <div className="grid gap-8 md:grid-cols-2">
          <Slider
            className="flex w-full flex-col gap-2"
            maxValue={section.athletes.max}
            minValue={section.athletes.min}
            step={section.athletes.step}
            value={athletes}
            onChange={(v) => setAthletes(Array.isArray(v) ? (v[0] ?? section.athletes.min) : v)}
          >
            <div className="flex items-center justify-between gap-3">
              <Label className="ld-label">{section.athletes.label}</Label>
              <Slider.Output className="font-semibold tabular-nums" />
            </div>
            <Slider.Track>
              <Slider.Fill />
              <Slider.Thumb />
            </Slider.Track>
            <div
              aria-hidden="true"
              className="ld-fine flex justify-between text-muted tabular-nums"
            >
              <span>{section.athletes.min.toLocaleString("en-US")}</span>
              <span>{section.athletes.max.toLocaleString("en-US")}</span>
            </div>
          </Slider>
          <div className="flex flex-col gap-1">
            <Stepper
              fewer={land?.fewer ?? section.branches.label}
              label={section.branches.label}
              max={section.branches.max}
              min={section.branches.min}
              more={land?.more ?? section.branches.label}
              step={section.branches.step}
              value={branches}
              onChange={setBranches}
            />
            {land ? (
              <Stepper
                fewer={land.fewer}
                label={land.staff.label}
                max={land.staff.max}
                min={land.staff.min}
                more={land.more}
                step={land.staff.step}
                value={staff}
                onChange={setStaff}
              />
            ) : null}
          </div>
        </div>
        <hr className="border-separator" />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-muted">{land?.billingLabel}</span>
          <BillingSwitch
            annualMonthsCharged={annualMonthsCharged}
            billing={s.billing}
            onChange={s.setBilling}
          />
        </div>
      </form>

      <div
        aria-labelledby={`${section._key}-result`}
        className="dark flex flex-col gap-4 rounded-(--radius-lg) bg-background p-8 text-foreground shadow-(--surface-shadow) max-md:p-5"
        role="group"
      >
        <div aria-live="polite" className="flex flex-col gap-4">
          {q && perAthlete ? (
            <>
              <p className="flex items-center gap-2" id={`${section._key}-result`}>
                <span className="ld-label text-muted">
                  {land?.bestFit ?? labels.pricing.yourMonthlyPrice}
                </span>
                <span className="ld-chip">{q.plan.name}</span>
                <Status kind="sample">{labels.common.estimate}</Status>
              </p>
              <p className="ld-price">
                <span className="sr-only">{labels.pricing.estimateSr}</span>
                <b>{formatPrice(q.total)}</b>
                <span>
                  {s.billing === "annual"
                    ? labels.pricing.perMonthBilledYearly
                    : (land?.perMonth ?? labels.pricing.perMonthBilledMonthly)}
                </span>
              </p>
              <dl className="ld-allow border-t border-separator pt-3">
                <dt>
                  {land
                    ? fill(q.plan.includedAthletes === null ? land.planOnly : land.planLine, {
                        plan: q.plan.name,
                        athletes,
                        included: q.plan.includedAthletes ?? "",
                      })
                    : q.plan.name}
                </dt>
                <dd>{formatPrice(q.planPrice)}</dd>
              </dl>
              <p className="ld-small text-muted">
                {land ? fill(land.perAthlete, { price: formatPrice(perAthlete) }) : null}{" "}
                {land && q.plan.paymentFeeBps !== null
                  ? fill(land.cardFee, { fee: formatFee(q.plan.paymentFeeBps) })
                  : null}{" "}
                {land && next && nextPrice
                  ? fill(land.nextPlan, { plan: next.name, price: formatPrice(nextPrice.perMonth) })
                  : null}
              </p>
              <Actions>
                {section.cta ? (
                  <Cta href={withPlan(section.cta.href, q.plan.id)} variant="outline">
                    {section.cta.label}
                  </Cta>
                ) : null}
                {land ? (
                  <More href={withPlan(land.trial.href, q.plan.id)}>{land.trial.label}</More>
                ) : null}
              </Actions>
            </>
          ) : (
            <>
              <p className="ld-h3" id={`${section._key}-result`}>
                {section.overLimit.title}
              </p>
              <p className="ld-small text-muted">{section.overLimit.body}</p>
              {custom?.fromPrice ? (
                <p className="font-semibold tabular-nums">
                  {custom.name}:{" "}
                  {fill(labels.pricing.fromPerMonth, {
                    price: formatPrice(priceIn(custom.fromPrice, s.currency)),
                  })}
                </p>
              ) : null}
              <Actions>
                <Cta href={section.overLimit.cta.href} variant="outline">
                  {section.overLimit.cta.label}
                </Cta>
              </Actions>
            </>
          )}
        </div>
        <p className="ld-fine mt-auto text-muted">
          {section.note} {s.region?.taxNote}
        </p>
      </div>
    </div>
  );
}
