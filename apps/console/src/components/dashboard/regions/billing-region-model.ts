/** Percent text ("5", "7.5") → basis points; null unless it is 0–100 with ≤ 2 decimals. */
export const parsePercent = (text: string): number | null =>
  /^\d{1,3}(\.\d{1,2})?$/.test(text.trim()) && Number(text) <= 100
    ? Math.round(Number(text) * 100)
    : null;

/** "ae, SA  kw" → ["AE", "SA", "KW"]: comma- or space-separated country codes, upper-cased. */
export const parseCountries = (text: string): string[] =>
  text
    .split(/[\s,]+/)
    .map((c) => c.trim().toUpperCase())
    .filter(Boolean);
