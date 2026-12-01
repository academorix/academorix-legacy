import type { PricingCurrency } from "@/src/constants/marketing/content";

import { CountryFlag } from "#components/land/kit/country-flag";
import { CURRENCY_FLAG } from "./currency";

/**
 * A currency's country flag from the site's one flag set (`kit/country-flag.tsx`, ACA-2321).
 * Decorative: the row names the currency. Currencies may show their country's flag
 * (apps/academorix/help/src/internal/standards/ui.md, "Choosing a value").
 */
export function CurrencyFlag({
  currency,
  className,
}: {
  currency: PricingCurrency;
  className?: string;
}) {
  return <CountryFlag className={className} code={CURRENCY_FLAG[currency]} size="md" />;
}
