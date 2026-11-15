/**
 * Prices as the pricing boards print them (LandPricingCurrencies): the currency's code and every
 * decimal it is charged in ("AED 249.00", "KWD 21.000", "USD 70.00"), from integer minor units.
 * The shared `formatMoney` drops whole decimals and writes "$"; a price list keeps them so dinar and
 * rial prices show their three decimals. Latin digits on every locale (docs/standards/ui.md 5g.9).
 */
import { currencyExponent, type Money } from "@academorix/domain";

const options = (currency: string) => {
  const exp = currencyExponent(currency);
  return { minimumFractionDigits: exp, maximumFractionDigits: exp, exp };
};

/** "AED 249.00". */
export function formatPrice(m: Money): string {
  const { exp, ...digits } = options(m.currency);
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: m.currency,
    currencyDisplay: "code",
    ...digits,
  }).format(m.amountMinor / 10 ** exp);
}

/** "249.00": the amount alone, in a table whose currency is named once above it. */
export function formatAmount(m: Money): string {
  const { exp, ...digits } = options(m.currency);
  return new Intl.NumberFormat("en-US", digits).format(m.amountMinor / 10 ** exp);
}
