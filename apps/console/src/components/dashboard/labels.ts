import type { StaffTitle, TeamLevel } from "@academorix/domain";
import { formatMoney, type Money } from "@academorix/domain";

export const LEVEL_LABEL: Readonly<Record<TeamLevel, string>> = {
  foundation: "Foundation",
  development: "Development",
  advanced: "Advanced",
  elite: "Elite",
};

export const STAFF_TITLE: Readonly<Record<StaffTitle, string>> = {
  head_coach: "Head coach",
  coach: "Coach",
  assistant_coach: "Assistant coach",
  front_desk: "Front desk",
  admin: "Admin",
};

export const COACH_TITLES: ReadonlySet<StaffTitle> = new Set([
  "head_coach",
  "coach",
  "assistant_coach",
]);

export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join("");

/** Integer minor-unit totals per currency — never summed as floats, never across currencies. */
export function moneyTotals(list: readonly Money[]): string {
  const by = new Map<string, number>();
  for (const m of list) by.set(m.currency, (by.get(m.currency) ?? 0) + m.amountMinor);
  if (by.size === 0) return "—";
  return [...by]
    .map(([currency, amountMinor]) => formatMoney({ amountMinor, currency }))
    .join(" + ");
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
