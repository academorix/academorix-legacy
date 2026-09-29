import type { Money } from "@academorix/domain";

import { moneyTotals } from "../labels";

/*
 * A list of amounts as MetricKpi props: one currency → a formatted money value; several →
 * "AED 1,200 + SAR 300" (never added across currencies); none → "—".
 */
export function moneySum(list: readonly Money[]): {
  kind: "money";
  value: number | null;
  currency?: string;
  display?: string;
} {
  const currencies = [...new Set(list.map((m) => m.currency))];
  if (currencies.length === 0) return { kind: "money", value: null };
  if (currencies.length > 1) return { kind: "money", value: null, display: moneyTotals(list) };
  return {
    kind: "money",
    currency: currencies[0],
    value: list.reduce((a, m) => a + m.amountMinor, 0),
  };
}
