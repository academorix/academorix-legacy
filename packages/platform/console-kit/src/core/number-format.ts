/*
 * Personal number style (R1-117, P2): how numbers are written for this person on screen.
 * Pure and import-free so it runs in scripts and tests. Display only: CSV and other exports keep
 * a plain decimal point, and anything sent to someone else follows the academy's or the
 * recipient's language. Money still goes through `formatMoney`.
 */

export type NumberStyle = "locale" | "comma-dot" | "dot-comma" | "space-comma";

export const NUMBER_STYLES = [
  "locale",
  "comma-dot",
  "dot-comma",
  "space-comma",
] as const satisfies readonly NumberStyle[];

/** The grouping and decimal marks each fixed style stands for (ICU data of these tags). */
const STYLE_TAG: Record<Exclude<NumberStyle, "locale">, string> = {
  "comma-dot": "en-US",
  "dot-comma": "de-DE",
  "space-comma": "ru-RU",
};

/** `-u-nu-<digits>` of a format tag, so a fixed style keeps the person's Digits choice. */
const digitsOf = (tag: string): string => /-u-(?:[a-z0-9]+-)*nu-([a-z0-9]+)/i.exec(tag)?.[1] ?? "";

/** The `Intl` tag a number is formatted with: the UI's own (`locale`), or the chosen style. */
export function numberLocaleFor(style: NumberStyle, uiLocale: string): string {
  if (style === "locale") return uiLocale;
  const nu = digitsOf(uiLocale);
  return nu ? `${STYLE_TAG[style]}-u-nu-${nu}` : STYLE_TAG[style];
}

/** A plain, locale-free decimal ("1234.56") for CSV and other machine-read output. */
export const plainNumber = (n: number): string => (Number.isFinite(n) ? String(n) : "");

/** One example, the way a style writes it: "1,234.56". Digits follow the UI's tag. */
export function numberExample(style: NumberStyle, uiLocale: string, value = 1234.56): string {
  return new Intl.NumberFormat(numberLocaleFor(style, uiLocale), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}
