import { addMoney, currencyExponent, formatMoney, money, type Money } from "@academorix/domain";

/*
 * Amounts as typed text and as lists of money. Money is integer minor units everywhere: a typed
 * "12.5" never becomes a float in state, and a total is never added across currencies. Display goes
 * through the domain's `formatMoney`; nothing here divides by 100.
 */

/**
 * Typed amount text → integer minor units, with string and integer arithmetic only. Accepts "." or
 * "," as the decimal mark and spaces (also a no-break space) or "," as thousands separators:
 * "12.50" → 1250 (AED), "1,250.5" → 125050, "12,5" → 1250. Null when it is not a valid amount for
 * the currency: empty, a letter, a sign, more decimals than the currency has, or not a safe integer.
 * For a CSV cell with a leading "-" use the domain's `amountToMinor`.
 */
export function parseMinor(text: string, currency: string): number | null {
  const exp = currencyExponent(currency);
  const t = text
    .trim()
    .replace(/[\s ]/g, "")
    .replace(/,(?=\d{1,3}$)/, ".")
    .replace(/,/g, "");
  const m = /^(\d*)(?:\.(\d*))?$/.exec(t);
  if (!m || (m[1] === "" && (m[2] ?? "") === "")) return null;
  const whole = m[1] ?? "";
  const frac = m[2] ?? "";
  if (frac.length > exp) return null;
  const digits = `${whole}${frac.padEnd(exp, "0")}`.replace(/^0+(?=\d)/, "");
  const n = Number(digits || "0");
  return Number.isSafeInteger(n) ? n : null;
}

/** Integer minor units → amount text for an input: 1250 (AED) → "12.50", -5 → "-0.05". */
export function minorToInput(minor: number, currency: string): string {
  const exp = currencyExponent(currency);
  const s = String(Math.abs(Math.trunc(minor))).padStart(exp + 1, "0");
  const whole = s.slice(0, s.length - exp);
  const frac = s.slice(s.length - exp);
  return `${minor < 0 ? "-" : ""}${whole}${exp > 0 ? `.${frac}` : ""}`;
}

/**
 * A list of amounts summed per currency, in the order each currency first appears. Never mixes
 * currencies; an empty list gives an empty array. Throws when an amount is not an integer.
 */
export function sumByCurrency(amounts: readonly Money[]): Money[] {
  const by = new Map<string, Money>();
  for (const m of amounts) {
    const prev = by.get(m.currency);
    by.set(m.currency, prev ? addMoney(prev, m) : money(m.amountMinor, m.currency));
  }
  return [...by.values()];
}

export interface FormatTotalsOptions {
  /** The reader's locale, passed to `formatMoney` (default "en"). */
  locale?: string;
  /** What an empty list shows (default ""). */
  empty?: string;
}

/** "AED 1,200" or "AED 1,200 + BHD 30" when the list spans currencies. */
export function formatTotals(amounts: readonly Money[], options: FormatTotalsOptions = {}): string {
  const { locale = "en", empty = "" } = options;
  const totals = sumByCurrency(amounts);
  return totals.length === 0 ? empty : totals.map((m) => formatMoney(m, locale)).join(" + ");
}
