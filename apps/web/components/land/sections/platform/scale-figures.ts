/**
 * The scale story's figures (docs/standards/ui.md 5g.2 "Scale story"), formatted on the server for
 * `./scale-client`: a branch's athletes, attendance and money collected, and the roll-up of every
 * branch. Latin digits on every language (`intlTag`); money through the landing's one money function,
 * per currency and never converted.
 */
import { intlTag, type Locale } from "@/lib/i18n/locale";
import type { PlatformAmount, PlatformBranch } from "@/lib/marketing/content";
import { formatPrice } from "@/lib/marketing/prices/money";

/** The three figures of a branch or a roll-up, as drawn: "186", "94%", "AED 96,400.00". */
export function figuresOf(
  b: { athletes: number; attendance: number; collected: readonly PlatformAmount[] },
  locale: Locale,
): [string, string, string] {
  const tag = intlTag(locale);
  return [
    new Intl.NumberFormat(tag).format(b.athletes),
    new Intl.NumberFormat(tag, { style: "percent" }).format(b.attendance / 100),
    b.collected.map((a) => formatPrice({ amountMinor: a.minor, currency: a.currency })).join(" · "),
  ];
}

/** The roll-up: athletes summed, attendance weighted by athletes, money per currency (never converted). */
export function rollUp(branches: readonly PlatformBranch[]): {
  athletes: number;
  attendance: number;
  collected: PlatformAmount[];
} {
  const athletes = branches.reduce((n, b) => n + b.athletes, 0);
  const attendance = athletes
    ? Math.round(branches.reduce((n, b) => n + b.athletes * b.attendance, 0) / athletes)
    : 0;
  const byCurrency = new Map<string, number>();
  for (const b of branches) {
    const c = b.collected.currency;
    byCurrency.set(c, (byCurrency.get(c) ?? 0) + b.collected.minor);
  }
  return {
    athletes,
    attendance,
    collected: [...byCurrency].map(([currency, minor]) => ({ currency, minor })),
  };
}
