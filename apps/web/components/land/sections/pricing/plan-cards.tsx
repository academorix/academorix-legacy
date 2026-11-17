"use client";

/**
 * The plan cards and the switches beside the page head, in the visitor's currency and billing
 * period. Prices come from the pricing document (the price book, integer minor units) and are
 * formatted with the shared money formatter; allowances come from `@academorix/domain`.
 */
import { ACADEMY_PLANS, AI_TOKEN_CREDITS_PER_MONTH, isAcademyPlanId } from "@academorix/domain";
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

import type { PricingPlan, PricingPlansSection, PricingRegion } from "@/lib/marketing/content";
import type { PlanRowKey, PricingCurrencyWords, PricingPlansLand } from "@/lib/marketing/content";
import { fill } from "@/lib/marketing/copy";

import { Status } from "../../kit/base";
import { Cta } from "../../kit/cta";
import { CurrencyPicker } from "../../util/preferences";
import { useSiteCopy } from "../../util/site-copy";
import { Amounts } from "./amounts";
import { formatPrice } from "./format";
import { PriceLine } from "./price-line";
import { BillingSwitch } from "./controls";
import { PricingCurrencyPicker } from "./currency-picker";
import { billed, formatFee, priceIn, type Billing } from "./pricing-math";
import { usePricing } from "./state";

/**
 * The billing switch, the currency picker and the note under them, beside the page head. With the
 * document's picker words it is this page's grouped picker; without, the site-wide one.
 */
export function PlanSwitches({
  regions,
  annualMonthsCharged,
  note,
  currency,
}: {
  regions: readonly PricingRegion[];
  annualMonthsCharged: number;
  note?: string;
  currency?: PricingCurrencyWords;
}) {
  const s = usePricing(regions);
  return (
    <div className="flex flex-col items-start gap-3 min-[900px]:items-end">
      <BillingSwitch
        annualMonthsCharged={annualMonthsCharged}
        billing={s.billing}
        onChange={s.setBilling}
      />
      {currency ? <PricingCurrencyPicker regions={regions} words={currency} /> : <CurrencyPicker />}
      {note ? <p className="ld-fine max-w-[34ch] min-[900px]:text-end">{note}</p> : null}
    </div>
  );
}

function rowValue(
  plan: PricingPlan,
  key: PlanRowKey,
  t: { unlimited: string; storageCell: string; custom: string },
): string {
  const num = (v: number | null) => (v === null ? t.unlimited : v.toLocaleString("en-US"));
  switch (key) {
    case "athletes":
      return num(plan.includedAthletes);
    case "branches":
      return num(plan.maxBranches);
    case "academies":
      // Academies one subscription includes (`ACADEMY_PLANS[…].organization`).
      return isAcademyPlanId(plan.id)
        ? num(ACADEMY_PLANS[plan.id].organization.academies)
        : t.custom;
    case "staff":
      return num(plan.staffLogins);
    case "aiCredits":
      return isAcademyPlanId(plan.id) ? num(AI_TOKEN_CREDITS_PER_MONTH[plan.id]) : t.custom;
    case "storage":
      return plan.storageGb === null ? t.custom : fill(t.storageCell, { size: plan.storageGb });
    case "cardFee":
      return plan.paymentFeeBps === null ? t.custom : formatFee(plan.paymentFeeBps);
  }
}

function PlanCard({
  plan,
  billing,
  currency,
  land,
  callout,
}: {
  plan: PricingPlan;
  billing: Billing;
  currency: PricingRegion["currency"];
  land: PricingPlansLand;
  /** The founding callout, drawn inside the card on phones. */
  callout?: ReactNode;
}) {
  const t = useSiteCopy().settings.labels.pricing;
  const p = billed(plan, billing, currency);
  const headingId = `plan-${plan.id}`;
  const support = land.support.find((s) => s.id === plan.id)?.text;
  // Phones keep fewer rows (LandPricingPhone board); the support row only when none are named.
  const phone = land.phoneRows?.length ? new Set(land.phoneRows) : null;
  return (
    <li
      aria-labelledby={headingId}
      className={cn(
        "ld-plan",
        plan.featured && "pick",
        callout && "max-md:pt-0 md:rounded-t-none max-md:overflow-hidden",
      )}
    >
      {callout ? <div className="-mx-5 md:hidden">{callout}</div> : null}
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
        <h3 className="ld-plan-n" id={headingId}>
          {plan.name}
        </h3>
        {plan.featured && plan.badge ? <Status kind="new">{plan.badge}</Status> : null}
      </div>
      <p className="ld-small text-muted min-[1100px]:min-h-[3lh]">{plan.forWho}</p>
      <div className="flex min-h-[64px] flex-col gap-1.5">
        {p ? (
          <>
            <PriceLine perMonth={land.perMonth} price={formatPrice(p.perMonth)} />
            <p className="ld-fine text-muted tabular-nums">
              <Amounts
                text={
                  billing === "annual" && plan.monthly
                    ? fill(land.monthlyLine, {
                        price: formatPrice(priceIn(plan.monthly, currency)),
                      })
                    : plan.yearly
                      ? fill(land.yearlyLine, {
                          price: formatPrice(priceIn(plan.yearly, currency)),
                        })
                      : ""
                }
              />
            </p>
          </>
        ) : (
          <>
            <PriceLine
              from={land.from}
              perMonth={land.perMonth}
              price={plan.fromPrice ? formatPrice(priceIn(plan.fromPrice, currency)) : t.custom}
            />
            <p className="ld-fine text-muted">{land.contractLine}</p>
          </>
        )}
      </div>
      <Cta block href={plan.cta.href} track={`cta.pricing.plan.${plan.id}`} variant="outline">
        {plan.cta.label}
        <span className="sr-only">{fill(t.planCta, { plan: plan.name })}</span>
      </Cta>
      <hr className="border-separator" />
      <dl className="ld-allow">
        {land.rows.map((r) => (
          <div
            key={r.key}
            className={cn("contents", phone && !phone.has(r.key) && "max-md:hidden")}
          >
            <dt>{r.label}</dt>
            <dd>{rowValue(plan, r.key, t)}</dd>
          </div>
        ))}
        {support ? (
          <div className={cn("contents", phone && "max-md:hidden")}>
            <dt>{land.supportLabel}</dt>
            <dd>{support}</dd>
          </div>
        ) : null}
      </dl>
      {plan.features.length ? (
        <>
          <hr className="border-separator" />
          <div className="flex flex-col gap-2">
            <p className="ld-label text-muted">{land.appsLabel}</p>
            {plan.features.map((f) => (
              <p key={f} className="ld-small">
                {f}
              </p>
            ))}
          </div>
        </>
      ) : null}
    </li>
  );
}

/**
 * The plan cards. `callout` (the founding area's callout, a server component that renders nothing
 * once the offer is closed or full) sits on top of `calloutPlan`'s card: in a row above the cards
 * on tablets and desktops, inside the card on phones.
 */
export function PlanCards({
  section,
  land,
  callout,
  calloutPlan,
}: {
  section: PricingPlansSection;
  land: PricingPlansLand;
  callout?: ReactNode;
  calloutPlan?: string;
}) {
  const s = usePricing(section.regions);
  const t = useSiteCopy().settings.labels.pricing;
  const calloutIndex = callout ? section.plans.findIndex((p) => p.id === calloutPlan) : -1;
  return (
    <div className="flex flex-col">
      <p className="sr-only" role="status">
        {fill(t.showing, {
          billing: s.billing === "annual" ? t.annual : t.monthly,
          region: s.region?.label ?? s.currency,
        })}
      </p>
      {calloutIndex >= 0 ? (
        // Above the cards on tablets and desktops, in the founding plan's column.
        <div className="ld-plans items-end max-md:hidden">
          {section.plans
            .slice(0, calloutIndex + 1)
            .map((p, i) =>
              i === calloutIndex ? <div key={p.id}>{callout}</div> : <span key={p.id} />,
            )}
        </div>
      ) : null}
      <ul className="ld-plans">
        {section.plans.map((plan, i) => (
          <PlanCard
            key={plan.id}
            billing={s.billing}
            callout={i === calloutIndex ? callout : undefined}
            currency={s.currency}
            land={land}
            plan={plan}
          />
        ))}
      </ul>
    </div>
  );
}
