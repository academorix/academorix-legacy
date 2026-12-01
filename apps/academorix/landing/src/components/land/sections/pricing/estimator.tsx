"use client";

/**
 * The estimator (LandPricingAddOns board): athletes on a slider, branches and staff logins on
 * steppers, add-ons on switches and the billing period; the result is the lowest-cost self-serve
 * plan that fits with the chosen add-ons (`quote` per plan, integer minor units, plus each add-on's
 * price from the pricing catalogue, or nothing where the plan includes it), its bill line by line,
 * and the next plan's price for the same academy. A plan that does not sell a chosen add-on does
 * not fit. Add-on prices exist in AED, SAR and USD only; in another currency the switches give way
 * to a line saying so.
 */
import { money, type Money } from "@academorix/domain";
import { Label, Slider, Switch } from "@heroui/react";
import { Check } from "@gravity-ui/icons";
import { useState } from "react";

import type {
  PricingEstimatorAddOn,
  PricingEstimatorSection,
  PricingPlan,
  PricingRegion,
} from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";

import { More } from "#components/land/kit/base";
import { Actions, Cta } from "#components/land/kit/cta";
import { useSiteCopy } from "#components/land/util/site-copy";
import { Amounts } from "./amounts";
import { formatAmount, formatPrice } from "./format";
import { PriceLine } from "./price-line";
import { BillingSwitch, Stepper } from "./controls";
import { SliderLocale } from "#components/land/util/slider-locale";
import { billed, formatFee, priceIn, quote, type Billing, type Quote } from "./pricing-math";
import { usePricing } from "./state";

/** `href` with `?plan=<id>` (or `&plan=` when it already has a query). */
const withPlan = (href: string, plan: string) =>
  `${href}${href.includes("?") ? "&" : "?"}plan=${encodeURIComponent(plan)}`;

/** An add-on's price on a plan per month under the billing period; `0` included, `null` not sold. */
function addOnOn(
  a: PricingEstimatorAddOn,
  plan: string,
  currency: string,
  billing: Billing,
  annualMonthsCharged: number,
): number | null {
  const p = a.prices.find((x) => x.plan === plan);
  if (!p) return null;
  if (p.included) return 0;
  const minor = p.price?.[currency as keyof typeof p.price];
  if (minor === undefined) return null;
  return billing === "annual" ? Math.round((minor * annualMonthsCharged) / 12) : minor;
}

interface Fit {
  q: Quote;
  addOns: { item: PricingEstimatorAddOn; price: Money }[];
  total: Money;
}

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
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () => new Set(land?.initialAddOns ?? []),
  );
  const items = land?.addOns?.items ?? [];
  // Add-on prices exist in the catalogue's currencies only (AED, SAR, USD).
  const priced = items.every((a) =>
    a.prices.every(
      (p) => p.included || p.price?.[s.currency as keyof typeof p.price] !== undefined,
    ),
  );
  const picked = priced ? items.filter((a) => chosen.has(a.id)) : [];

  /** The plan's bill for this academy, or null when it does not fit. */
  const fitOf = (plan: PricingPlan): Fit | null => {
    if (land && plan.staffLogins !== null && staff > plan.staffLogins) return null;
    const q = quote([plan], athletes, branches, s.billing, s.currency);
    if (!q) return null;
    const addOns: Fit["addOns"] = [];
    for (const item of picked) {
      const v = addOnOn(item, plan.id, s.currency, s.billing, annualMonthsCharged);
      if (v === null) return null;
      addOns.push({ item, price: money(v, q.total.currency) });
    }
    const sum = addOns.reduce((n, a) => n + a.price.amountMinor, 0);
    return { q, addOns, total: money(q.total.amountMinor + sum, q.total.currency) };
  };
  const fits = plans.map((p) => ({ plan: p, fit: fitOf(p) }));
  const custom = plans.find((p) => !p.monthly && p.fromPrice);
  // Extra athletes never beat moving up: once a plan's price plus its extra athletes reaches the
  // custom plan's "from" price, the academy is Enterprise-sized (the catalogue's G4 rule).
  const customFrom = custom?.fromPrice ? priceIn(custom.fromPrice, s.currency) : null;
  const cheapest = fits.reduce<Fit | null>(
    (b, f) => (f.fit && (!b || f.fit.total.amountMinor < b.total.amountMinor) ? f.fit : b),
    null,
  );
  const best =
    cheapest &&
    customFrom &&
    customFrom.currency === cheapest.q.total.currency &&
    cheapest.q.total.amountMinor >= customFrom.amountMinor
      ? null
      : cheapest;
  const perAthlete = best
    ? money(Math.round(best.total.amountMinor / Math.max(1, athletes)), best.total.currency)
    : null;
  // The next self-serve plan up, priced for the same academy.
  const next = best
    ? plans.slice(plans.indexOf(best.q.plan) + 1).find((p) => billed(p, s.billing, s.currency))
    : undefined;
  const nextFit = next ? fits.find((f) => f.plan === next)?.fit : null;
  const nextPrice = next ? (nextFit?.total ?? billed(next, s.billing, s.currency)?.perMonth) : null;

  const toggle = (id: string, on: boolean) =>
    setChosen((prev) => {
      const nextSet = new Set(prev);
      if (on) nextSet.add(id);
      else nextSet.delete(id);
      return nextSet;
    });

  /** The lowest price of an add-on in the visitor's currency ("AED 29.00", "from AED 59.00"). */
  const fromPrice = (a: PricingEstimatorAddOn) => {
    const values = a.prices
      .map((p) => p.price?.[s.currency as keyof typeof p.price])
      .filter((v): v is number => v !== undefined);
    if (!values.length) return null;
    const p = formatPrice(money(Math.min(...values), s.currency));
    return a.from && land?.addOns ? fill(land.addOns.from, { price: p }) : p;
  };

  return (
    <div className="grid items-stretch gap-6 min-[1100px]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
      <form
        aria-label={section.title}
        className="ld-form gap-6!"
        onSubmit={(e) => e.preventDefault()}
      >
        <div className="grid gap-8 md:grid-cols-2">
          <SliderLocale>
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
          </SliderLocale>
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
        {land?.addOns && items.length ? (
          <>
            <hr className="border-separator" />
            <fieldset className="flex flex-col gap-1">
              <legend className="ld-label mb-1 text-muted">{land.addOns.label}</legend>
              {priced ? (
                <div className="grid gap-x-8 md:grid-cols-2">
                  {items.map((a) => (
                    <Switch
                      key={a.id}
                      className="min-h-11 w-full"
                      isSelected={chosen.has(a.id)}
                      onChange={(on) => toggle(a.id, on)}
                    >
                      <Switch.Content className="w-full">
                        <Switch.Control>
                          <Switch.Thumb />
                        </Switch.Control>
                        <Label className="flex-1 text-sm">{a.label}</Label>
                        <span className="text-sm text-muted tabular-nums">{fromPrice(a)}</span>
                      </Switch.Content>
                    </Switch>
                  ))}
                </div>
              ) : (
                <p className="ld-small text-muted">{land.addOns.unavailable}</p>
              )}
            </fieldset>
          </>
        ) : null}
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
        className="flex flex-col gap-4 rounded-(--radius-lg) bg-surface p-8 shadow-(--surface-shadow) max-md:p-5"
        data-testid="estimator-result"
        role="group"
      >
        <div aria-live="polite" className="flex flex-col gap-4">
          {best && perAthlete ? (
            <>
              <p className="flex items-center gap-2" id={`${section._key}-result`}>
                <span className="ld-label text-muted">
                  {land?.bestFit ?? labels.pricing.yourMonthlyPrice}
                </span>
                <span className="ld-chip">
                  <Check aria-hidden="true" className="text-mark" />
                  {best.q.plan.name}
                </span>
              </p>
              <span className="sr-only">{labels.pricing.estimateSr}</span>
              <PriceLine
                perMonth={
                  s.billing === "annual"
                    ? labels.pricing.perMonthBilledYearly
                    : (land?.perMonth ?? labels.pricing.perMonthBilledMonthly)
                }
                price={formatPrice(best.total)}
                roll={false}
              />
              <dl className="pr-bill-rows rounded-(--radius-lg) border border-separator">
                <div>
                  <dt>
                    {land
                      ? fill(
                          best.q.plan.includedAthletes === null ? land.planOnly : land.planLine,
                          {
                            plan: best.q.plan.name,
                            athletes: athletes.toLocaleString("en-US"),
                            included: (best.q.plan.includedAthletes ?? "").toLocaleString("en-US"),
                          },
                        )
                      : best.q.plan.name}
                  </dt>
                  <dd>{formatAmount(best.q.planPrice)}</dd>
                </div>
                {best.addOns.map((a) => (
                  <div key={a.item.id}>
                    <dt>{a.item.label}</dt>
                    <dd>{formatAmount(a.price)}</dd>
                  </div>
                ))}
                {land?.extraAthletes ? (
                  <div>
                    <dt>{land.extraAthletes}</dt>
                    <dd>
                      {formatAmount(
                        money(
                          best.q.extraAthletes * (best.q.extraAthletePrice?.amountMinor ?? 0),
                          best.total.currency,
                        ),
                      )}
                    </dd>
                  </div>
                ) : null}
                {land?.vat && land.vatValue ? (
                  <div>
                    <dt>{land.vat}</dt>
                    <dd>{land.vatValue}</dd>
                  </div>
                ) : null}
                {land?.total ? (
                  <div className="font-semibold">
                    <dt className="text-foreground!">{land.total}</dt>
                    <dd>{formatAmount(best.total)}</dd>
                  </div>
                ) : null}
              </dl>
              <p className="ld-small text-muted">
                {land ? (
                  <Amounts text={fill(land.perAthlete, { price: formatPrice(perAthlete) })} />
                ) : null}{" "}
                {land && best.q.plan.paymentFeeBps !== null
                  ? fill(land.cardFee, { fee: formatFee(best.q.plan.paymentFeeBps) })
                  : null}{" "}
                {land && next && nextPrice ? (
                  <Amounts
                    text={fill(land.nextPlan, { plan: next.name, price: formatPrice(nextPrice) })}
                  />
                ) : null}
              </p>
              <Actions>
                {section.cta ? (
                  <Cta href={withPlan(section.cta.href, best.q.plan.id)} variant="secondary">
                    {section.cta.label}
                  </Cta>
                ) : null}
                {land ? (
                  <More href={withPlan(land.trial.href, best.q.plan.id)}>{land.trial.label}</More>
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
                  <Amounts
                    text={fill(labels.pricing.fromPerMonth, {
                      price: formatPrice(priceIn(custom.fromPrice, s.currency)),
                    })}
                  />
                </p>
              ) : null}
              <Actions>
                <Cta href={section.overLimit.cta.href} variant="secondary">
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
