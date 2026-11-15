"use client";

import type { PricingPlan, PricingRegion } from "@/lib/marketing/content";

import { useSiteCopy } from "../../util/site-copy";
import { formatPrice } from "./format";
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
    <p className="ld-price">
      {!plan.monthly ? <span>{from}</span> : null}
      <b>{table ? formatPrice(priceIn(table, currency)) : t.custom}</b>
      <span>{perMonth}</span>
    </p>
  );
}
