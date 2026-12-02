/**
 * The price region currencies the landing prices in, and the one a server render uses before the
 * visitor's own choice is known. Pure (no hooks), so the content loader can use it; the client
 * preference (`src/components/land/util/preferences/currency.ts`: cookie, then geo) replaces it after
 * hydration, as everywhere else on the site.
 */
export const PRICE_CURRENCIES = ["USD", "SAR", "AED", "QAR", "KWD", "BHD", "OMR"] as const;
export type PriceCurrency = (typeof PRICE_CURRENCIES)[number];

/** The currency the price book is authored in; the fallback when a price has none in the visitor's. */
export const BASE_CURRENCY = "AED" as const;

/**
 * The currency the PROSE prices (sentences, tables, captions in the content) open in: the price
 * book's own, AED, the home market's, in every language. The plan cards and the estimator replace
 * their currency with the visitor's own choice (cookie, then country) after hydration; prose is
 * server-rendered text and stays in AED with its code, so a UAE visitor never sees two currencies
 * on one page. (Owner rule: money prints with its code and two decimals.)
 */
export function defaultCurrencyFor(_locale: string): PriceCurrency {
  return BASE_CURRENCY;
}

export const isPriceCurrency = (v: unknown): v is PriceCurrency =>
  (PRICE_CURRENCIES as readonly unknown[]).includes(v);
