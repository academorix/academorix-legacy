import { type StaffTitle, type TeamLevel, formatMoney, type Money } from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

/** Catalog keys of the team levels and staff titles — read them with `t(LEVEL_KEY[level])`. */
export const LEVEL_KEY: Readonly<Record<TeamLevel, AcademorixMessageKey>> = {
  foundation: "console.labels.level.foundation",
  development: "console.labels.level.development",
  advanced: "console.labels.level.advanced",
  elite: "console.labels.level.elite",
};

export const STAFF_TITLE_KEY: Readonly<Record<StaffTitle, AcademorixMessageKey>> = {
  head_coach: "console.labels.staffTitle.head_coach",
  coach: "console.labels.staffTitle.coach",
  assistant_coach: "console.labels.staffTitle.assistant_coach",
  front_desk: "console.labels.staffTitle.front_desk",
  admin: "console.labels.staffTitle.admin",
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
