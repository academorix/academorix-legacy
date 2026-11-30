import { formatMoney } from "@academorix/domain";

/**
 * A money-shaped audit value ({ amountMinor, currency }) as text, through `formatMoney`, so the
 * currency's own digits apply (AED 12.50, JPY 1,250, BHD 1.250) and no float scaling happens here.
 * A currency the formatter refuses (not an ISO code) falls back to the integer minor units with
 * the code, never a guessed decimal point (ACA-668, P15).
 */
export function formatAuditMoney(amountMinor: number, currency: string): string {
  try {
    return formatMoney({ amountMinor, currency });
  } catch {
    return `${amountMinor} ${currency} (minor units)`;
  }
}
