/**
 * Price tokens: how a price is written inside content (a document, a dictionary, a Studio field).
 *
 * A price is never typed. Where a sentence carries one, it carries a token that names the price
 * book entry; `resolvePrices` (`./resolve.constant.ts`) fills it from the public catalogue (the code price
 * book as the fallback) in the visitor's price region currency, after translation, so a dictionary
 * entry holds the same token as its English key.
 *
 *   {{price:KEY}}    the amount with its currency code, two decimals: "AED 29.00"
 *   {{amount:KEY}}   the amount alone, after one that names the currency: "99.00"
 *   {{currency}}     the code of the currency the sentence is priced in: "AED" ("Prices in {{currency}}")
 *
 * KEY is a dotted path into the price book (all lower case):
 *
 *   plan.<plan>.month                  the plan's monthly list price (Enterprise: its "from" price)
 *   plan.<plan>.overage                the plan's price for an athlete past the tolerance
 *   addon.<addon>.<plan>               an add-on's flat price on a plan
 *   addon.<addon>.<plan>.setup         its one-off set-up on that plan
 *   addon.<addon>.<plan>.unit          its price per unit (employee, check) on that plan
 *   meter.<meter>                      a usage price per `per` units (meter keys carry dots)
 *   pack.<pack>                        a prepaid pack (video_10h, sidekick_500, sms_ae_500 ...)
 *   founding.<offer>.month|list        the founding offer's monthly price during the offer (0 while
 *                                      it is free: never print it) and its plan's list price
 *   example.<line>                     a line of the best-price example month
 *
 * Own domain is a priced add-on on every plan (owner, 15 Nov 2026) and the price book still
 * includes it from Pro, so the pages write `addon.own_domain.starter`: Starter's price, everywhere.
 */

/** A price token (groups 1-2) or the currency token (group 3). */
export const PRICE_TOKEN = /\{\{(?:(price|amount):([a-z0-9_.]+)|(currency))\}\}/g;

export type PriceTokenKind = "price" | "amount" | "currency";

const PLAN = "(?:starter|pro|business|enterprise)";
export const PRICE_KEY = new RegExp(
  `^(?:plan\\.${PLAN}\\.(?:month|overage)` +
    `|addon\\.[a-z_]+\\.${PLAN}(?:\\.(?:setup|unit))?` +
    `|meter\\.[a-z_]+(?:\\.[a-z_]+)*` +
    `|pack\\.[a-z0-9_]+` +
    `|founding\\.[a-z0-9_]+\\.(?:month|list)` +
    `|example\\.[a-z_]+)$`,
);

export const isPriceKey = (key: string): boolean => PRICE_KEY.test(key);

/** `{{price:KEY}}`: the amount with its currency code. */
export const price = (key: string): string => `{{price:${key}}}`;
/** `{{amount:KEY}}`: the amount alone. */
export const amount = (key: string): string => `{{amount:${key}}}`;
/** `{{currency}}`: the currency code the sentence is priced in. */
export const CURRENCY = "{{currency}}";

export interface FoundToken {
  kind: PriceTokenKind;
  /** The price book key ("" for `{{currency}}`). */
  key: string;
  /** The token as written, braces included. */
  raw: string;
}

/** Every token in `text`, in order. */
export function tokensIn(text: string): FoundToken[] {
  return [...text.matchAll(PRICE_TOKEN)].map((m) => ({
    kind: (m[3] ? "currency" : m[1]) as PriceTokenKind,
    key: m[2] ?? "",
    raw: m[0],
  }));
}

export const hasPriceToken = (text: string): boolean => new RegExp(PRICE_TOKEN.source).test(text);

/** Every token anywhere in a content value (strings in objects and arrays). */
export function collectTokens(value: unknown, into: FoundToken[] = []): FoundToken[] {
  if (typeof value === "string") into.push(...tokensIn(value));
  else if (Array.isArray(value)) for (const v of value) collectTokens(v, into);
  else if (value && typeof value === "object")
    for (const v of Object.values(value)) collectTokens(v, into);
  return into;
}
