"use client";

import { money } from "@academorix/domain";

import type { Locale } from "@/src/functions/i18n/locale.function";
import type { PriceTable } from "@/src/constants/marketing/content";

import { formatPrice } from "../pricing/format";
import { PriceLine } from "../pricing/price-line";
import { useCurrency } from "./currency";

/**
 * A plan's price per month in the visitor's display currency, from the pricing document's price
 * table (integer minor units). A currency the table has no amount for shows the USD one, never a
 * conversion.
 */
export function PlanPrice({
  table,
  locale,
  from,
  perMonth,
}: {
  table: PriceTable;
  locale: Locale;
  /** "from", before a price agreed with the academy. */
  from?: string;
  perMonth: string;
}) {
  const currency = useCurrency(locale);
  const amount = table[currency];
  const price = amount === undefined ? money(table.USD, "USD") : money(amount, currency);
  return <PriceLine as="span" from={from} perMonth={perMonth} price={formatPrice(price)} />;
}
