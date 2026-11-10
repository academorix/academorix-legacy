/** Minor-unit exponent per currency: three decimals for BHD, KWD, OMR and JOD, two otherwise. */
export function currencyExponent(currency: string): number {
  return ["BHD", "KWD", "OMR", "JOD"].includes(currency) ? 3 : 2;
}

/** Major-unit input (what a person types) → integer minor units. Never stores a float. */
export function toMinorUnits(major: number, currency: string): number {
  return Math.round(major * 10 ** currencyExponent(currency));
}

/** Integer minor units → major units, for an input's display value. */
export function fromMinorUnits(minor: number, currency: string): number {
  return minor / 10 ** currencyExponent(currency);
}
