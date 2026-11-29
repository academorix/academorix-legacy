import type { TaxPolicy } from "@academorix/domain";

/** Tax entry / rounding and desk cash rounding rules (settings audit slice 4): pure, no service imports. */

interface Entry {
  key: string;
  value: unknown;
}

export interface SalesPolicy extends TaxPolicy {
  cashRoundingMinor: number;
  /** `tax.display.prices`: what families are shown for a catalogue price (default inclusive). */
  display: "inclusive" | "exclusive";
}

/** Pure: the policy from Registry entries; a missing or odd value falls back to today's behaviour. */
export function salesPolicyFrom(entries: Entry[]): SalesPolicy {
  const v = (k: string) => entries.find((e) => e.key === k)?.value;
  const step = v("payments.cash.roundingMinor");
  return {
    entry: v("tax.priceEntry") === "gross" ? "gross" : "net",
    rounding: v("tax.rounding") === "document" ? "document" : "line",
    cashRoundingMinor: typeof step === "number" && Number.isInteger(step) && step > 1 ? step : 0,
    display: v("tax.display.prices") === "exclusive" ? "exclusive" : "inclusive",
  };
}
