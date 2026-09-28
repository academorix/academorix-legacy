"use client";

import { formatMoney } from "@academorix/domain";
import { Check, CircleCheck } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type { PricingPlan, PricingPlansSection } from "@/lib/marketing/content";

import { Badge } from "./badge";
import { CtaLink } from "./cta-link";
import { BillingSwitch, CurrencySwitch, usePricingState } from "./pricing/controls";
import { billed, monthsSaved, priceIn, type Billing } from "./pricing/pricing-math";

type Props = Pick<
  PricingPlansSection,
  "plans" | "regions" | "annualMonthsCharged" | "assurances" | "note"
>;

/** Billing + currency switches. Rendered beside the plans header. */
export function PricingSwitches({
  regions,
  annualMonthsCharged,
}: Pick<PricingPlansSection, "regions" | "annualMonthsCharged">) {
  const s = usePricingState(regions[0]?.currency ?? "AED");
  const saved = monthsSaved(annualMonthsCharged);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <BillingSwitch
        billing={s.billing}
        savingLabel={saved > 0 ? `Save ${saved} month${saved === 1 ? "" : "s"}` : null}
        onChange={s.setBilling}
      />
      <CurrencySwitch currency={s.currency} regions={regions} onChange={s.setCurrency} />
    </div>
  );
}

function PlanCard({
  plan,
  billing,
  currency,
  annualMonthsCharged,
}: {
  plan: PricingPlan;
  billing: Billing;
  currency: Props["regions"][number]["currency"];
  annualMonthsCharged: number;
}) {
  const p = plan.monthly
    ? billed(priceIn(plan.monthly, currency), billing, annualMonthsCharged)
    : null;
  const headingId = `plan-${plan.id}`;
  return (
    <li
      aria-labelledby={headingId}
      className={cn(
        "relative flex flex-col gap-6 rounded-[6px] bg-surface p-6 md:p-8",
        plan.featured
          ? "shadow-[0_0_0_1.5px_var(--volt)] lg:-my-3 lg:py-11"
          : "shadow-(--surface-shadow)",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="type-title italic" id={headingId}>
          {plan.name}
        </h2>
        {plan.featured && plan.badge ? <Badge tone="new">{plan.badge}</Badge> : null}
      </div>
      <p className="type-body text-muted">{plan.forWho}</p>
      <div className="min-h-[92px]">
        {p ? (
          <>
            <p className="flex items-baseline gap-2">
              <span className="font-display text-[48px] leading-[0.9] font-black tabular-nums">
                {formatMoney(p.perMonth)}
              </span>
              <span className="text-sm text-muted">/ month</span>
            </p>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {p.year && p.saving
                ? `Billed ${formatMoney(p.year)} a year · you save ${formatMoney(p.saving)}`
                : "Billed monthly"}
            </p>
          </>
        ) : (
          <>
            <p className="font-display text-[48px] leading-[0.9] font-black">Let’s talk</p>
            <p className="mt-2 text-sm text-muted">Priced with your academy</p>
          </>
        )}
      </div>
      <p className="type-data text-sm">{plan.limits}</p>
      <ul className="flex flex-col gap-3 text-sm" aria-label={`Included in ${plan.name}`}>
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
        <span className="sr-only"> — {plan.name} plan</span>
      </CtaLink>
    </li>
  );
}

/** The plan cards, reading the shared billing/currency selection. */
export function PricingCards({ plans, regions, annualMonthsCharged, assurances, note }: Props) {
  const s = usePricingState(regions[0]?.currency ?? "AED");
  const region = regions.find((r) => r.currency === s.currency) ?? regions[0];
  return (
    <div className="flex flex-col gap-8">
      <p className="sr-only" role="status">
        {`Showing ${s.billing} prices in ${region?.label ?? s.currency}.`}
      </p>
      <ul className="grid gap-4 lg:grid-cols-3 lg:items-stretch">
        {plans.map((plan) => (
          <PlanCard
            key={plan.id}
            annualMonthsCharged={annualMonthsCharged}
            billing={s.billing}
            currency={s.currency}
            plan={plan}
          />
        ))}
      </ul>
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
