"use client";

import { formatMoney } from "@academorix/domain";

import type { PriceTable } from "@/lib/marketing/content";
import { fill } from "@/lib/marketing/copy";

import { useSiteCopy } from "../../site/site-copy";
import { priceIn } from "../pricing/pricing-math";
import { useCurrency } from "./currency";

/**
 * A plan's headline price for the pricing teasers, in the visitor's display currency: "Free
 * forever", "From USD 29 / month", or the "From" price of a plan priced with the academy.
 */
export function PlanFromPrice({
  monthly,
  freeForever,
  fromPrice,
}: {
  monthly: PriceTable | null;
  freeForever?: boolean;
  fromPrice?: PriceTable | null;
}): string {
  const { locale, settings } = useSiteCopy();
  const t = settings.labels.pricing;
  const currency = useCurrency(locale);
  if (freeForever) return t.freeForever;
  const price = monthly ?? fromPrice;
  if (!price) return t.pricedWithYou;
  return fill(t.fromPerMonth, { price: formatMoney(priceIn(price, currency)) });
}
