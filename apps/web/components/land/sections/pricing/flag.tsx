import { cn } from "@heroui/styles";
import { AE, BH, KW, OM, QA, SA, US } from "country-flag-icons/react/3x2";

import type { PricingCurrency } from "@/lib/marketing/content";

import { CURRENCY_FLAG } from "./currency";

const COUNTRY = { AE, BH, KW, OM, QA, SA, US } as const;

/**
 * A currency's country flag, 3:2 with rounded corners and a 1px inner hairline so white fields keep
 * their edge in both themes (the same look as the footer's picker). Decorative: the row names the
 * currency. Currencies may show their country's flag (docs/standards/ui.md, "Choosing a value").
 */
export function CurrencyFlag({
  currency,
  className,
}: {
  currency: PricingCurrency;
  className?: string;
}) {
  const Country = COUNTRY[CURRENCY_FLAG[currency]];
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative block h-4 w-6 shrink-0 overflow-hidden rounded-[3px]",
        "after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:ring-1 after:ring-separator after:ring-inset",
        className,
      )}
    >
      <Country
        aria-hidden="true"
        className="block size-full"
        preserveAspectRatio="xMidYMid slice"
      />
    </span>
  );
}
