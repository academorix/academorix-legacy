"use client";

import { formatMoney } from "@academorix/domain";

import type { PriceTable } from "@/lib/marketing/content";
import { fill } from "@/lib/marketing/copy";

import { useSiteCopy } from "../../site/site-copy";
import { priceIn } from "../pricing/pricing-math";
import { useCurrency } from "./currency";

/** "From AED 750 / month" in the visitor's display currency (pricing teasers). */
export function PlanFromPrice({ monthly }: { monthly: PriceTable | null }): string {
  const { locale, settings } = useSiteCopy();
  const t = settings.labels.pricing;
  const currency = useCurrency(locale);
  if (!monthly) return t.pricedWithYou;
  return fill(t.fromPerMonth, { price: formatMoney(priceIn(monthly, currency)) });
}
