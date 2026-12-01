"use client";

/**
 * The `/pricing` hero's subject (LandPricing board): the plan picker in its tray, with the bill
 * preview lifted beside it. Athletes on a slider; the example academy's branches and staff logins
 * are fixed rows. The fitting plan is the lowest-cost self-serve plan (`quote`, integer minor
 * units) and the bill adds the hero's one add-on (your own domain, priced from the catalogue).
 * Prices follow the visitor's currency and the page's billing period (shared with the plan cards).
 */
import { money } from "@academorix/domain";
import { Check } from "@gravity-ui/icons";
import { Label, Slider } from "@heroui/react";
import { cn } from "@heroui/styles";
import { useState } from "react";

import type {
  PricingHeroPicker,
  PricingPlan,
  PricingRegion,
} from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";

import { useSiteCopy } from "#components/land/util/site-copy";
import { BillingSwitch } from "./controls";
import { SliderLocale } from "#components/land/util/slider-locale";
import { formatPrice } from "./format";
import { quote } from "./pricing-math";
import { usePricing } from "./state";

export function HeroPicker({
  picker,
  plans,
  regions,
  annualMonthsCharged,
}: {
  picker: PricingHeroPicker;
  plans: readonly PricingPlan[];
  regions: readonly PricingRegion[];
  annualMonthsCharged: number;
}) {
  const s = usePricing(regions);
  const t = useSiteCopy().settings.labels.pricing;
  const [athletes, setAthletes] = useState(picker.athletes.initial);
  const fitting = plans.filter(
    (p) =>
      (p.staffLogins === null || picker.staff.value <= p.staffLogins) &&
      (p.maxBranches === null || picker.branches.value <= p.maxBranches),
  );
  const q = quote(fitting, athletes, picker.branches.value, s.billing, s.currency);
  // The add-on in the visitor's currency (the catalogue prices AED, SAR and USD), per month under
  // the billing period (yearly charges `annualMonthsCharged` months for twelve).
  const addOnMonthly = picker.addOn ? picker.addOn.price[s.currency] : undefined;
  const addOn =
    addOnMonthly === undefined
      ? null
      : money(
          s.billing === "annual"
            ? Math.round((addOnMonthly * annualMonthsCharged) / 12)
            : addOnMonthly,
          s.currency,
        );
  const extra = q
    ? money(q.extraAthletes * (q.extraAthletePrice?.amountMinor ?? 0), q.total.currency)
    : null;
  const total = q ? money(q.total.amountMinor + (addOn?.amountMinor ?? 0), q.total.currency) : null;
  const ticks = [0, 1, 2, 3, 4].map(
    (i) => picker.athletes.min + ((picker.athletes.max - picker.athletes.min) * i) / 4,
  );
  const currencyName = s.region?.label ?? s.currency;

  return (
    <>
      <div aria-label={picker.label} className="ld-browser fr-bare fr-tray pr-pick" role="group">
        <div className="ld-screen flex w-full min-w-0 flex-col gap-4 p-5">
          <div className="flex items-center justify-between gap-3">
            <b className="text-[15px] font-semibold">{picker.title}</b>
            <BillingSwitch
              annualMonthsCharged={annualMonthsCharged}
              billing={s.billing}
              short
              onChange={s.setBilling}
            />
          </div>
          <SliderLocale>
            <Slider
              className="flex w-full flex-col gap-2"
              maxValue={picker.athletes.max}
              minValue={picker.athletes.min}
              step={picker.athletes.step}
              value={athletes}
              onChange={(v) => setAthletes(Array.isArray(v) ? (v[0] ?? picker.athletes.min) : v)}
            >
              <Label className="ld-label text-muted">{picker.athletesLabel}</Label>
              <Slider.Output className="pr-big" />
              <Slider.Track>
                <Slider.Fill />
                <Slider.Thumb />
              </Slider.Track>
              <div
                aria-hidden="true"
                className="flex justify-between text-xs text-muted tabular-nums"
              >
                {ticks.map((v) => (
                  <span key={v}>{v.toLocaleString("en-US")}</span>
                ))}
              </div>
            </Slider>
          </SliderLocale>
          <dl className="pr-rows">
            <div>
              <dt>{picker.branches.label}</dt>
              <dd>{picker.branches.value}</dd>
            </div>
            <div>
              <dt>{picker.staff.label}</dt>
              <dd>{picker.staff.value}</dd>
            </div>
          </dl>
          <ul aria-label={picker.plansLabel} className="flex flex-wrap gap-1.5">
            {plans.map((p) => {
              const on = q?.plan.id === p.id;
              return (
                <li key={p.id} className={cn("ld-chip", on && "pr-chip-on")}>
                  {on ? <Check aria-hidden="true" /> : null}
                  {on ? fill(picker.fits, { plan: p.name }) : p.name}
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <div aria-live="polite" className="pr-bill">
        <div className="flex flex-col gap-0.5 px-3.5 py-3">
          <b className="text-[13px] font-semibold">{picker.bill.title}</b>
          <span className="text-xs text-muted">
            {fill(picker.bill.sub, {
              billing: s.billing === "annual" ? t.annual : t.monthly,
              currency: currencyName,
            })}
          </span>
        </div>
        {q && total && extra ? (
          <>
            <dl className="pr-bill-rows">
              <div>
                <dt>{fill(picker.bill.planLine, { plan: q.plan.name })}</dt>
                <dd>{formatPrice(q.planPrice)}</dd>
              </div>
              <div>
                <dt>
                  {fill(picker.bill.athletesLine, {
                    athletes: athletes.toLocaleString("en-US"),
                    included: (q.plan.includedAthletes ?? athletes).toLocaleString("en-US"),
                  })}
                </dt>
                <dd>{formatPrice(extra)}</dd>
              </div>
              {picker.addOn && addOn ? (
                <div>
                  <dt>{picker.addOn.label}</dt>
                  <dd>{formatPrice(addOn)}</dd>
                </div>
              ) : null}
            </dl>
            <div className="pr-bill-total">
              <span className="flex flex-col gap-1">
                <span className="text-xs text-muted">{picker.bill.total}</span>
                <span className="pr-total">{formatPrice(total)}</span>
              </span>
              <span className="ld-st ok">
                <Check aria-hidden="true" />
                {fill(picker.bill.fit, { plan: q.plan.name })}
              </span>
            </div>
          </>
        ) : (
          <p className="pr-bill-total text-sm font-semibold">{picker.bill.over}</p>
        )}
      </div>
    </>
  );
}
