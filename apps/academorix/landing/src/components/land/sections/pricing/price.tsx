"use client";

import type { PricingPlan, PricingRegion } from "@/src/constants/marketing/content";

import { useSiteCopy } from "#components/land/util/site-copy";
import { formatPrice } from "./format";
import { PriceLine } from "./price-line";
import { priceIn } from "./pricing-math";
import { usePricing } from "./state";

/** A plan's "from" price (or its monthly price) in the visitor's currency: "from AED 3,299.00 a month". */
export function FromPrice({
  plan,
  regions,
  from,
  perMonth,
}: {
  plan: PricingPlan;
  regions: readonly PricingRegion[];
  from: string;
  perMonth: string;
}) {
  const { currency } = usePricing(regions);
  const t = useSiteCopy().settings.labels.pricing;
  const table = plan.monthly ?? plan.fromPrice;
  return (
    <PriceLine
      from={!plan.monthly ? from : undefined}
      perMonth={perMonth}
      price={table ? formatPrice(priceIn(table, currency)) : t.custom}
    />
  );
}
