import { addMoney, currencyExponent, formatMoney, money, type Money } from "@academorix/domain";

/*
 * Amounts as typed text and as lists of money. Money is integer minor units everywhere: a typed
 * "12.5" never becomes a float in state, and a total is never added across currencies. Display goes
 * through the domain's `formatMoney`; nothing here divides by 100.
 */

const ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩";
const EXT_ARABIC_INDIC = "۰۱۲۳۴۵۶۷۸۹";

/** Digits of any script as 0-9, the Arabic decimal mark as "." and the Arabic thousands mark as ",". */
function asciiNumerals(text: string): string {
  return text.replace(/[٠-٩۰-۹٫٬]/g, (ch) => {
    if (ch === "٫") return ".";
    if (ch === "٬") return ",";
    const i = ARABIC_INDIC.indexOf(ch);
    return String(i >= 0 ? i : EXT_ARABIC_INDIC.indexOf(ch));
  });
}

/** Thousands groups: one to three digits (no leading zero), then groups of exactly three. */
function groupedBy(text: string, sep: string): boolean {
  return text.split(sep).every((part, i) => (i === 0 ? /^[1-9]\d{0,2}$/ : /^\d{3}$/).test(part));
}

/**
 * Typed amount text → integer minor units, with string and integer arithmetic only: a typed "12.5"
 * never becomes a float in state. Digits of any script; spaces (also no-break) are ignored.
 *
 * Which mark is the decimal one, so that a thousands mark is never read as a decimal:
 * - both "." and "," present: the last of them is the decimal mark, the other groups thousands
 *   ("1,250.5" and "1.250,5" are both 1250.5); the groups must be of three digits.
 * - one kind, more than once: thousands marks only ("1,250,000"), groups of three digits.
 * - "." once: the decimal mark ("12.5", "1.234" in KWD).
 * - "," once: the decimal mark when one or two digits follow ("12,5", "12,50"); with exactly three
 *   digits after a one-to-three-digit head ("1,500") it is thousands for a two-decimal currency,
 *   and refused for a three-decimal one (BHD, KWD, OMR, JOD), where "1,500" could be 1.5 or 1500.
 *
 * Null when it is not a valid amount for the currency: empty, a letter, a sign, badly grouped,
 * ambiguous, more decimals than the currency has, or not a safe integer. For a CSV cell with a
 * leading "-" use the domain's `amountToMinor`.
 */
export function parseMinor(text: string, currency: string): number | null {
  const exp = currencyExponent(currency);
  const t = asciiNumerals(text)
    .trim()
    .replace(/[\s\u00a0\u202f]/g, "");
  if (!/^[\d.,]+$/.test(t)) return null;

  const dots = t.split(".").length - 1;
  const commas = t.split(",").length - 1;
  let whole: string;
  let frac = "";

  if (dots > 0 && commas > 0) {
    const dec = t.lastIndexOf(".") > t.lastIndexOf(",") ? "." : ",";
    const thou = dec === "." ? "," : ".";
    const at = t.lastIndexOf(dec);
    const head = t.slice(0, at);
    if ((dec === "." ? dots : commas) !== 1 || head.includes(dec) || !groupedBy(head, thou)) {
      return null;
    }
    whole = head.split(thou).join("");
    frac = t.slice(at + 1);
  } else if (dots > 1 || commas > 1) {
    const sep = dots > 1 ? "." : ",";
    if (!groupedBy(t, sep)) return null;
    whole = t.split(sep).join("");
  } else if (dots === 1) {
    const at = t.indexOf(".");
    whole = t.slice(0, at);
    frac = t.slice(at + 1);
  } else if (commas === 1) {
    const at = t.indexOf(",");
    const head = t.slice(0, at);
    const tail = t.slice(at + 1);
    if (tail.length === 3 && groupedBy(head, ",")) {
      if (exp === 3) return null;
      whole = head + tail;
    } else if (tail.length <= 3) {
      whole = head;
      frac = tail;
    } else {
      return null;
    }
  } else {
    whole = t;
  }

  if (whole === "" && frac === "") return null;
  if (frac.length > exp) return null;
  const digits = `${whole}${frac.padEnd(exp, "0")}`.replace(/^0+(?=\d)/, "");
  const n = Number(digits || "0");
  return Number.isSafeInteger(n) ? n : null;
}

/**
 * Integer minor units → amount text for an input: 1250 (AED) → "12.50", -5 → "-0.05". Throws a
 * RangeError for anything that is not a safe integer (NaN, Infinity, a fraction, a number past
 * MAX_SAFE_INTEGER): minor units are whole numbers, and printing junk into an amount field is worse
 * than failing where the bad number came from.
 */
export function minorToInput(minor: number, currency: string): string {
  if (!Number.isSafeInteger(minor))
    throw new RangeError(`minorToInput: ${String(minor)} is not a safe integer of minor units`);
  const exp = currencyExponent(currency);
  const s = String(Math.abs(Math.trunc(minor))).padStart(exp + 1, "0");
  const whole = s.slice(0, s.length - exp);
  const frac = s.slice(s.length - exp);
  return `${minor < 0 ? "-" : ""}${whole}${exp > 0 ? `.${frac}` : ""}`;
}

/**
 * A list of amounts summed per currency, in the order each currency first appears. Never mixes
 * currencies; an empty list gives an empty array. Throws when an amount is not an integer, and a
 * RangeError when a running total passes the safe integer range (past it, integer addition silently
 * loses digits, which for money is a wrong total, not an approximation).
 */
export function sumByCurrency(amounts: readonly Money[]): Money[] {
  const by = new Map<string, Money>();
  for (const m of amounts) {
    const prev = by.get(m.currency);
    const next = prev ? addMoney(prev, m) : money(m.amountMinor, m.currency);
    if (!Number.isSafeInteger(next.amountMinor))
      throw new RangeError(
        `sumByCurrency: the ${m.currency} total passes the largest safe integer`,
      );
    by.set(m.currency, next);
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
