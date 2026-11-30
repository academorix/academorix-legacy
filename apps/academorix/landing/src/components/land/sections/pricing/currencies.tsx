"use client";

/**
 * `pricingCurrencies` — every plan in every currency the price book carries (LandPricingCurrencies
 * board). Wide screens: one table, a row per currency, a column per plan, each cell the monthly
 * price and, under it, the per-month price on yearly billing. Phones: one card per currency. The
 * visitor's display currency is tinted and carries a check and a word, so colour is never the
 * only signal. Prices come from the page's plans (the price book, integer minor units) through
 * the shared money formatter; names from the plans section's picker words.
 */
import { Check } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type {
  PricingCurrenciesSection,
  PricingCurrency,
  PricingCurrencyWords,
  PricingPlan,
  PricingRegion,
} from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";

import { Amounts } from "./amounts";
import { formatPrice } from "./format";
import { CurrencyFlag } from "./flag";
import { priceIn } from "./pricing-math";
import { usePricing } from "./state";

/** The two lines of a plan's cell in one currency. */
function cell(plan: PricingPlan, c: PricingCurrency, section: PricingCurrenciesSection) {
  if (plan.monthly) {
    return {
      price: formatPrice(priceIn(plan.monthly, c)),
      under: plan.yearly
        ? fill(section.yearlyLine, { price: formatPrice(priceIn(plan.yearly, c)) })
        : null,
    };
  }
  return {
    price: plan.fromPrice
      ? fill(section.fromLine, { price: formatPrice(priceIn(plan.fromPrice, c)) })
      : section.agreed,
    under: plan.fromPrice ? section.agreed : null,
  };
}

function CurrentMark({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap text-accent-soft-foreground">
      <Check aria-hidden="true" className="size-3.5 text-mark" />
      {label}
    </span>
  );
}

export function PricingCurrencies({
  section,
  plans,
  regions,
  words,
}: {
  section: PricingCurrenciesSection;
  plans: readonly PricingPlan[];
  regions: readonly PricingRegion[];
  words?: PricingCurrencyWords;
}) {
  const { currency } = usePricing(regions);
  // The picker's order (Gulf, then elsewhere), else the plans section's.
  const order = words?.groups.flatMap((g) => g.currencies) ?? regions.map((r) => r.currency);
  const offered = new Set(regions.map((r) => r.currency));
  const currencies = order.filter((c) => offered.has(c));
  const name = (c: PricingCurrency) => {
    const n = words?.names.find((x) => x.currency === c);
    return n?.long ?? n?.name;
  };

  return (
    <>
      <div className="overflow-hidden rounded-(--radius-lg) bg-surface shadow-(--surface-shadow) max-[899px]:hidden">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">{section.title}</caption>
          <thead>
            <tr className="border-b border-separator">
              <th className="ld-label px-5 py-3.5 text-start font-medium text-muted" scope="col">
                {section.columnLabel}
              </th>
              {plans.map((p) => (
                <th
                  key={p.id}
                  className="ld-label px-5 py-3.5 text-start font-medium text-muted"
                  scope="col"
                >
                  {p.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {currencies.map((c) => {
              const on = c === currency;
              return (
                <tr
                  key={c}
                  aria-current={on ? "true" : undefined}
                  className={cn(
                    "border-b border-separator last:border-b-0",
                    on && "bg-accent-soft text-accent-soft-foreground",
                  )}
                >
                  <th className="px-5 py-3.5 text-start align-top font-normal" scope="row">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <CurrencyFlag currency={c} />
                      <b className="font-mono font-semibold" lang="en">
                        {c}
                      </b>
                      <span className={cn("ld-small", !on && "text-muted")}>{name(c)}</span>
                      {on ? <CurrentMark label={section.currentLabel} /> : null}
                    </span>
                  </th>
                  {plans.map((p) => {
                    const v = cell(p, c, section);
                    return (
                      <td key={p.id} className="px-5 py-3.5 align-top">
                        <b className="block font-semibold tabular-nums">
                          <Amounts text={v.price} />
                        </b>
                        {v.under ? (
                          <span className={cn("ld-fine block tabular-nums", !on && "text-muted")}>
                            <Amounts text={v.under} />
                          </span>
                        ) : null}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ul className="flex flex-col gap-3 min-[900px]:hidden">
        {currencies.map((c) => {
          const on = c === currency;
          return (
            <li
              key={c}
              aria-current={on ? "true" : undefined}
              className={cn(
                "flex flex-col gap-3 rounded-(--radius-lg) bg-surface p-4 shadow-(--surface-shadow)",
                on && "bg-accent-soft text-accent-soft-foreground",
              )}
            >
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <CurrencyFlag currency={c} />
                <b className="font-mono font-semibold" lang="en">
                  {c}
                </b>
                <span className={cn("ld-small", !on && "text-muted")}>{name(c)}</span>
                {on ? (
                  <span className="ms-auto">
                    <CurrentMark label={section.currentLabel} />
                  </span>
                ) : null}
              </p>
              <dl className="ld-allow border-t border-separator pt-3">
                {plans.map((p) => {
                  const v = cell(p, c, section);
                  return (
                    <div key={p.id} className="contents">
                      <dt className={cn(on && "text-accent-soft-foreground")}>{p.name}</dt>
                      <dd>
                        <span className="block">
                          <Amounts text={v.price} />
                        </span>
                        {v.under ? (
                          <span className={cn("ld-fine block font-normal", !on && "text-muted")}>
                            <Amounts text={v.under} />
                          </span>
                        ) : null}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </li>
          );
        })}
      </ul>

      {section.points?.length ? (
        <ul className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-sm max-md:flex-col">
          {section.points.map((point) => (
            <li key={point} className="inline-flex items-start gap-1.5">
              <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-mark" />
              {point}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
