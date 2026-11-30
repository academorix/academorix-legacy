"use client";

import { useSiteCopy } from "@/src/components/site/site-copy";
import { CURRENCY_FLAG, isSupportedCurrency, setCurrency, useCurrency } from "./currency";
import { PreferencePicker, type PickerOption } from "./picker";

/** The footer picker's trigger id: the pricing page's "change currency" link focuses it. */
export const CURRENCY_PICKER_ID = "currency-picker";

/**
 * Currency picker: a site-wide display preference (see `./currency`). Rows come from
 * `siteSettings.preferences.currencies`, limited to the codes the pricing tables carry.
 */
export function CurrencyPicker({
  id,
  className,
  popoverClassName,
}: {
  id?: string;
  className?: string;
  popoverClassName?: string;
}) {
  const { locale, settings } = useSiteCopy();
  const { preferences } = settings;
  const currency = useCurrency(locale);
  const options: PickerOption[] = preferences.currencies
    .filter((c) => isSupportedCurrency(c.id))
    .map((c) => ({
      id: c.id,
      flag: CURRENCY_FLAG[c.id as keyof typeof CURRENCY_FLAG],
      label: c.id,
      detail: c.label,
      textValue: `${c.id} ${c.label}`,
    }));
  if (options.length < 2) return null;
  return (
    <PreferencePicker
      className={className}
      popoverClassName={popoverClassName}
      id={id}
      label={preferences.currencyLabel}
      options={options}
      selected={currency}
      onSelect={(c) => {
        if (isSupportedCurrency(c)) setCurrency(c);
      }}
    />
  );
}
