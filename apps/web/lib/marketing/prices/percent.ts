/**
 * The ONE basis-point fee text of the landing: 150 bps in, "1.5%" out. Pure and dependency-free (the
 * content documents, the Studio seed and the pricing components all reach it). A fee is a share of
 * a payment, not an amount of money, so it never goes through the money function.
 *
 * `atLeastOneDecimal` picks the two shapes the site prints today: the pricing page and the Pay tour
 * keep one decimal ("1.0%", "1.5%", "0.75%"); the pricing prose drops a whole number's decimal
 * ("1%", "1.5%", "0.75%"). Whether the two should agree is a design decision, not made here.
 */
export function formatFeeBps(
  bps: number,
  options: { atLeastOneDecimal?: boolean; locale?: string } = {},
): string {
  const { atLeastOneDecimal = false, locale = "en" } = options;
  return new Intl.NumberFormat(locale, {
    style: "percent",
    minimumFractionDigits: atLeastOneDecimal ? 1 : 0,
    maximumFractionDigits: 2,
  }).format(bps / 10_000);
}
