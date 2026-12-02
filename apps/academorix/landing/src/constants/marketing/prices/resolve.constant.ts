/**
 * Fills price tokens (`./tokens.constant.ts`) in a content value. Runs on the finished document (after the
 * dictionary has translated it), so a translated sentence carries the same token as its English key.
 *
 * Rules, in order:
 *   - the string is priced in `ctx.currency` when EVERY token in it has an amount in that currency
 *     (one sentence never mixes currencies: "AED 29.00 a month on Starter, 99.00 on Pro");
 *   - else in the book's own currency (AED), always with its code, never converted;
 *   - a token the table does not carry at all prints nothing (the amount is left out, never guessed)
 *     and is reported through `ctx.onMissing`. The drift test (`scripts/__tests__/prices-in-content.test.mjs`)
 *     makes that unreachable for shipped content;
 *   - before all of these: a string with a token of an add-on that is not on sale (`isOffSaleKey`,
 *     the Ads connector since 28 Nov) prints the "Not on sale yet" words in full, never an amount,
 *     whatever the table or the catalogue carries and whichever document (code, Studio) holds it.
 */
import { BASE_CURRENCY } from "./currency.constant";
import { NOT_ON_SALE_TEXT, isOffSaleKey, type PriceTable } from "./book.constant";
import { formatAmount, formatPrice } from "./money.constant";
import { PRICE_TOKEN, collectTokens, tokensIn } from "./tokens.constant";

export interface PriceContext {
  /** The visitor's price region currency. */
  currency: string;
  table: PriceTable;
  /**
   * The currency `{{currency}}` names: set per section by `resolvePrices` to the one the section's
   * prices are in (the visitor's, or the book's AED when a price lacks it), so a table caption
   * agrees with its cells.
   */
  sectionCurrency?: string;
  /** Called once per unresolved key. */
  onMissing?: (key: string) => void;
  /**
   * The words a string with a price of an add-on that is not on sale prints instead (the visitor's
   * language); `NOT_ON_SALE_TEXT` (English) when absent.
   */
  notOnSale?: string;
}

/** The currency a string with these keys is priced in, or null when no currency has them all. */
export function currencyFor(keys: readonly string[], ctx: PriceContext): string | null {
  for (const currency of [ctx.currency, BASE_CURRENCY])
    if (keys.every((k) => ctx.table[k]?.[currency] !== undefined)) return currency;
  return null;
}

/** `text` with its tokens filled. */
export function resolveText(text: string, ctx: PriceContext): string {
  if (!text.includes("{{")) return text;
  const found = tokensIn(text);
  if (found.length === 0) return text;
  const keys = found.filter((t) => t.kind !== "currency").map((t) => t.key);
  // Off sale: the whole string is the "Not on sale yet" words ("{{price}} a month on Pro" would
  // otherwise read as a price with its amount left out).
  if (keys.some(isOffSaleKey)) return ctx.notOnSale ?? NOT_ON_SALE_TEXT;
  const currency =
    keys.length === 0 ? (ctx.sectionCurrency ?? ctx.currency) : currencyFor(keys, ctx);
  const out = text.replace(
    PRICE_TOKEN,
    (_raw, kind: string | undefined, key: string | undefined) => {
      if (kind === undefined) return currency ?? ctx.sectionCurrency ?? ctx.currency;
      const minor = currency === null ? undefined : ctx.table[key!]?.[currency];
      if (minor === undefined || currency === null) {
        ctx.onMissing?.(key!);
        return "";
      }
      const m = { amountMinor: minor, currency };
      return kind === "amount" ? formatAmount(m) : formatPrice(m);
    },
  );
  return out.replace(/ {2,}/g, " ").trim();
}

/** Every price key a value carries. */
const keysOf = (value: unknown): string[] =>
  collectTokens(value)
    .filter((t) => t.kind !== "currency")
    .map((t) => t.key);

/** `value` with every string's tokens filled; the same object back when nothing changed. */
export function resolvePrices<T>(value: T, ctx: PriceContext): T {
  if (typeof value === "string") return resolveText(value, ctx) as T;
  // A document's sections are the unit of one currency: a caption names what its cells show.
  if (
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    "_type" in value &&
    "sections" in value &&
    Array.isArray((value as { sections: unknown }).sections)
  ) {
    const doc = value as unknown as { sections: unknown[] };
    const sections = doc.sections.map((section) => {
      const scoped = { ...ctx, sectionCurrency: currencyFor(keysOf(section), ctx) ?? ctx.currency };
      return resolvePrices(section, scoped);
    });
    const changed = sections.some((s, i) => s !== doc.sections[i]);
    const rest = resolveRest(value as Record<string, unknown>, ctx);
    return (changed || rest !== value ? { ...rest, sections } : value) as T;
  }
  if (Array.isArray(value)) {
    let out: unknown[] | null = null;
    value.forEach((v, i) => {
      const n = resolvePrices(v, ctx);
      if (n !== v) (out ??= [...value])[i] = n;
    });
    return (out ?? value) as T;
  }
  if (value && typeof value === "object") {
    let out: Record<string, unknown> | null = null;
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const n = resolvePrices(v, ctx);
      if (n !== v) (out ??= { ...(value as Record<string, unknown>) })[k] = n;
    }
    return (out ?? value) as T;
  }
  return value;
}

/** A document's own fields other than its sections, resolved. */
function resolveRest(doc: Record<string, unknown>, ctx: PriceContext): Record<string, unknown> {
  let out: Record<string, unknown> | null = null;
  for (const [k, v] of Object.entries(doc)) {
    if (k === "sections") continue;
    const n = resolvePrices(v, ctx);
    if (n !== v) (out ??= { ...doc })[k] = n;
  }
  return out ?? doc;
}
