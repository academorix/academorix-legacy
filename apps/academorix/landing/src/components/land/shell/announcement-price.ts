/**
 * The announcement bar's words in the visitor's display currency (ACA-2364, CTO 26 Nov: "the top
 * bar price follows the chosen currency, and every price on the page reads from the one pricing
 * catalogue, so the bar and the cards can't disagree").
 *
 * The server sends the bar's sentence once per currency (`BarWords.inCurrency`), each filled from
 * the same price table the home's plan cards read (`util/pricing-data.ts` `cardPriceTable`), or by
 * the website endpoint, whose promotion carries its sentence in every currency the cards show
 * (`textByCurrency`, from the price books; ACA-2488). This picks one with the cards' own rule
 * (`sections/home/plan-price.tsx`): the visitor's currency, else the USD one (never a conversion),
 * else the words the server drew. Pure, so the shell's client part and the tests share it.
 */

/** The sentence and the places clause of the bar, priced in one currency. */
export interface BarCurrencyWords {
  text: string;
  /** A places clause drawn in bold after the sentence, or null. */
  places: string | null;
}

/** What the picker reads from a bar: its default words and the words per currency. */
export interface PricedBar extends BarCurrencyWords {
  inCurrency?: Partial<Record<string, BarCurrencyWords>>;
}

/** The bar's words for `currency`: its own, else USD (the cards' fallback), else the default. */
export function barWordsIn(bar: PricedBar, currency: string): BarCurrencyWords {
  const words = bar.inCurrency?.[currency] ?? bar.inCurrency?.USD;
  return words ?? { text: bar.text, places: bar.places };
}

/**
 * The bar's words per currency from an endpoint promotion's sentence per currency (ACA-2488): one
 * entry for each of `currencies` the endpoint wrote a sentence in, never a converted or guessed
 * one (a currency it left out falls back with `barWordsIn`'s rule). A promotion carries no places
 * clause of its own: its sentence holds `{placesLeft}` already filled.
 */
export function promotionWordsByCurrency<C extends string>(
  textByCurrency: Readonly<Partial<Record<string, string>>>,
  currencies: readonly C[],
): Partial<Record<C, BarCurrencyWords>> {
  const out: Partial<Record<C, BarCurrencyWords>> = {};
  for (const currency of currencies) {
    const text = textByCurrency[currency];
    if (text) out[currency] = { text, places: null };
  }
  return out;
}
