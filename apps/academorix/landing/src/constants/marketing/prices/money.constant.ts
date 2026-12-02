/**
 * The ONE money function of the landing. Every price the site prints, in a component, a document, an
 * Open Graph frame, `llms.txt` or the facts page, comes from here: integer minor units in, the
 * currency's code and every decimal it is charged in out ("AED 249.00", "USD 70.00", "KWD 21.000"),
 * Latin digits on every language (apps/academorix/docs/src/internal/standards/ui.md 5g.9).
 *
 * Why not `formatMoney` from `@academorix/domain` alone (AGENTS.md rule 3): it drops whole decimals
 * ("AED 249") and writes "$" for dollars; a price list keeps every decimal and the code. It cannot be
 * changed from here (the shared price book belongs to the build lane), so this module is the thin
 * landing wrapper: the money type, `currencyExponent` and `money()` are the domain's; only the
 * display rule is added. Once `formatMoney` takes a `fixed` option this body becomes one call.
 */
import { currencyExponent, money, type Money } from "@academorix/domain";

export { currencyExponent, money, type Money };

const digits = (currency: string) => {
  const exp = currencyExponent(currency);
  return { minimumFractionDigits: exp, maximumFractionDigits: exp, exp };
};

/** "AED 249.00": the code, a no-break space (code and figure never part at a line end), every decimal. */
export function formatPrice(m: Money): string {
  const { exp, ...fraction } = digits(m.currency);
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: m.currency,
    currencyDisplay: "code",
    ...fraction,
  }).format(m.amountMinor / 10 ** exp);
}

/** "249.00": the amount alone, after a first amount that already names the currency. */
export function formatAmount(m: Money): string {
  const { exp, ...fraction } = digits(m.currency);
  return new Intl.NumberFormat("en-US", fraction).format(m.amountMinor / 10 ** exp);
}

/** `formatPrice` from the two plain values (a minor-unit amount and a currency code). */
export const priceText = (amountMinor: number, currency: string): string =>
  formatPrice({ amountMinor, currency });
