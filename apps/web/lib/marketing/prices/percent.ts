/**
 * The ONE basis-point fee text of the landing: 150 bps in, "1.5%" out. Pure and dependency-free (the
 * content documents, the Studio seed and the pricing components all reach it). A fee is a share of
 * a payment, not an amount of money, so it never goes through the money function.
 *
 * One shape everywhere (CTO decision 26 Nov, ACA-1376 / WEB-T44): a whole number prints without a
 * decimal ("1%", never "1.0%"), otherwise up to two decimals ("1.5%", "0.75%"). The fee value itself
 * stays a setting (the plan's basis points); only its wording is fixed here.
 */
export function formatFeeBps(bps: number, options: { locale?: string } = {}): string {
  const { locale = "en" } = options;
  return new Intl.NumberFormat(locale, {
    style: "percent",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(bps / 10_000);
}
