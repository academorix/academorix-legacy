"use client";

import { formatMoney } from "@academorix/domain";
import { Check, CircleCheck } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type { PricingPlan, PricingPlansSection } from "@/lib/marketing/content";

import { fill } from "@/lib/marketing/copy";

import { useSiteCopy } from "../site/site-copy";
import { Badge } from "./badge";
import { CtaLink } from "./cta-link";
import { CurrencyHint } from "./preferences/currency-hint";
import { FreeBand } from "./pricing/free-band";
import { BillingSwitch, usePricingState } from "./pricing/controls";
import { LIMIT_KEYS, limitLine } from "./pricing/plan-limits";
import { billed, monthsSaved, priceIn, type Billing } from "./pricing/pricing-math";

type Props = Pick<PricingPlansSection, "plans" | "regions" | "assurances" | "note" | "freeBand">;

/**
 * Billing switch and the display-currency hint (the currency itself is picked in the footer).
 * Rendered beside the plans header.
 */
export function PricingSwitches({
  regions,
  annualMonthsCharged,
}: Pick<PricingPlansSection, "regions" | "annualMonthsCharged">) {
  const s = usePricingState(regions);
  const t = useSiteCopy().settings.labels.pricing;
  const saved = monthsSaved(annualMonthsCharged);
  return (
    // `scroll-mt-24` keeps the switches clear of the sticky site header when scrolled to.
    <div className="flex scroll-mt-24 flex-col items-start gap-3 lg:items-end">
      <BillingSwitch
        billing={s.billing}
        savingLabel={
          saved > 0 ? (saved === 1 ? t.saveOneMonth : fill(t.saveMonths, { count: saved })) : null
        }
        onChange={s.setBilling}
      />
      <CurrencyHint currency={s.currency} />
    </div>
  );
}

function PlanCard({
  plan,
  billing,
  currency,
}: {
  plan: PricingPlan;
  billing: Billing;
  currency: Props["regions"][number]["currency"];
}) {
  const p = billed(plan, billing, currency);
  const headingId = `plan-${plan.id}`;
  const t = useSiteCopy().settings.labels.pricing;
  const priceCls =
    "font-display text-[44px] leading-[0.9] font-black tabular-nums xl:text-[38px] 2xl:text-[42px]";
  return (
    <li
      aria-labelledby={headingId}
      className={cn(
        "relative flex flex-col gap-5 rounded-[6px] bg-surface p-6 md:p-7 xl:p-5 2xl:p-6",
        plan.featured
          ? "shadow-[0_0_0_1.5px_var(--volt)] xl:-my-3 xl:py-8"
          : "shadow-(--surface-shadow)",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="type-title italic" id={headingId}>
          {plan.name}
        </h2>
        {plan.featured && plan.badge ? <Badge tone="new">{plan.badge}</Badge> : null}
      </div>
      {/* Two lines reserved at four columns, so the prices line up across the cards. */}
      <p className="type-body text-muted xl:min-h-[2lh]">{plan.forWho}</p>
      <div className="min-h-[92px]">
        {plan.freeForever ? (
          <>
            <p className={priceCls}>{t.free}</p>
            <p className="mt-2 text-sm text-muted">{t.freeForever}</p>
          </>
        ) : p ? (
          <>
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span className={priceCls}>{formatMoney(p.perMonth)}</span>
              <span className="text-sm text-muted">{t.perMonth}</span>
            </p>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {p.year && p.saving
                ? fill(t.billedAnnually, {
                    year: formatMoney(p.year),
                    saving: formatMoney(p.saving),
                  })
                : t.billedMonthly}
            </p>
          </>
        ) : (
          <>
            <p className={priceCls}>{t.custom}</p>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {plan.fromPrice
                ? `${fill(t.fromPerMonth, { price: formatMoney(priceIn(plan.fromPrice, currency)) })} · ${t.annualContract}`
                : t.pricedWithAcademy}
            </p>
          </>
        )}
      </div>
      <ul
        className="type-data flex flex-col gap-1.5 border-y border-separator py-4 text-sm tabular-nums"
        aria-label={plan.limits}
      >
        {LIMIT_KEYS.map((k) => (
          <li key={k}>{limitLine(plan, k, currency, t)}</li>
        ))}
      </ul>
      <ul
        className="flex flex-col gap-3 text-sm"
        aria-label={fill(t.includedIn, { plan: plan.name })}
      >
        {plan.features.map((f) => (
          <li key={f} className="flex gap-2.5">
            <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-mark" />
            {f}
          </li>
        ))}
      </ul>
      <CtaLink
        className="mt-auto w-full"
        href={plan.cta.href}
        size="lg"
        variant={plan.featured ? "primary" : "outline"}
      >
        {plan.cta.label}
        <span className="sr-only">{fill(t.planCta, { plan: plan.name })}</span>
      </CtaLink>
    </li>
  );
}

/** The plan cards, reading the shared billing/currency selection. */
export function PricingCards({ plans, regions, assurances, note, freeBand }: Props) {
  const s = usePricingState(regions);
  const t = useSiteCopy().settings.labels.pricing;
  const { region } = s;
  // With a free band, the free-forever plan leaves the row of cards and becomes the band.
  const free = freeBand ? plans.find((p) => p.freeForever) : undefined;
  const cards = free ? plans.filter((p) => p !== free) : plans;
  return (
    <div className="flex flex-col gap-8">
      <p className="sr-only" role="status">
        {fill(t.showing, {
          billing: s.billing === "annual" ? t.annual : t.monthly,
          region: region?.label ?? s.currency,
        })}
      </p>
      <ul
        className={cn(
          "grid gap-4 md:grid-cols-2 lg:items-stretch",
          cards.length === 4 ? "xl:grid-cols-4" : "lg:grid-cols-3 xl:grid-cols-5",
        )}
      >
        {cards.map((plan) => (
          <PlanCard key={plan.id} billing={s.billing} currency={s.currency} plan={plan} />
        ))}
      </ul>
      {free && freeBand ? (
        <FreeBand
          band={freeBand}
          cta={free.cta}
          ctaLabelSuffix={fill(t.planCta, { plan: free.name })}
        />
      ) : null}
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        {assurances?.length ? (
          <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {assurances.map((a) => (
              <li key={a} className="inline-flex items-center gap-1.5">
                <CircleCheck aria-hidden className="size-4 text-success" />
                {a}
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex max-w-[52ch] flex-col gap-1 text-sm text-muted md:text-end">
          {region ? <p>{region.taxNote}</p> : null}
          {note ? <p>{note}</p> : null}
        </div>
      </div>
    </div>
  );
}
