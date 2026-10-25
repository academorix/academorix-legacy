"use client";

import type { PriceTable } from "@/lib/marketing/content";
import { fill } from "@/lib/marketing/copy";
import { formatPrice } from "@/lib/marketing/money";

import { useSiteCopy } from "../../site/site-copy";
import { priceIn } from "../pricing/pricing-math";
import { useCurrency } from "./currency";

/**
 * A plan's headline price for the pricing teasers, in the visitor's display currency: "From
 * AED 249 / month", or the "From" price of a plan priced with the academy.
 */
export function PlanFromPrice({
  monthly,
  fromPrice,
}: {
  monthly: PriceTable | null;
  fromPrice?: PriceTable | null;
}): string {
  const { locale, settings } = useSiteCopy();
  const t = settings.labels.pricing;
  const currency = useCurrency(locale);
  const price = monthly ?? fromPrice;
  if (!price) return t.pricedWithYou;
  return fill(t.fromPerMonth, { price: formatPrice(priceIn(price, currency), locale) });
}
