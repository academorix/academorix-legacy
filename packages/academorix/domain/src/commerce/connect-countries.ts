import { SIGNUP_COUNTRIES } from "../platform/signup";

/*
 * The countries where an academy may connect Stripe (Academorix Pay) — ONE place to change.
 * Stripe's availability page lists only the United Arab Emirates among the product's countries
 * (checked 2026-11-12, https://stripe.com/global); the owner re-checks before adding another. In
 * every other country card payments are not offered yet; recording cash / bank transfer works.
 */
export const CONNECT_COUNTRIES: readonly string[] = ["AE"];

export const isConnectCountry = (country: string | null | undefined): boolean =>
  !!country && CONNECT_COUNTRIES.includes(country.toUpperCase());

/** i18n key of the refusal (en / ar / ru in packages/figentra/i18n). */
export const CONNECT_COUNTRY_UNAVAILABLE_KEY = "error.commerce.connectCountryUnavailable";

/*
 * HARDCODED-SCAN-PLAN move 10 (Markets), piece A. `CONNECT_COUNTRIES` above is the SEED and the
 * FALLBACK: the platform setting `markets.connect.countries` (Ops > Platform settings) holds the
 * list in force, chosen among the countries we sell in (`SIGNUP_COUNTRIES`). It can never be
 * empty: an empty list would switch card payments off for every academy, and a country that is
 * not one we sell in cannot be offered.
 */
export const CONNECT_COUNTRY_CATALOGUE = SIGNUP_COUNTRIES;

/** Why `v` is not an allowed value of `markets.connect.countries` (null = allowed). */
export function connectCountriesProblem(v: unknown): string | null {
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string"))
    return "must be a list of countries";
  const list = v as string[];
  if (list.length === 0) return "offer card payments in at least one country";
  const unknown = list.find((c) => !(CONNECT_COUNTRY_CATALOGUE as readonly string[]).includes(c));
  if (unknown !== undefined) return `unknown country "${unknown}"`;
  if (new Set(list).size !== list.length) return "each country can be listed once";
  return null;
}

/** The list to use for a stored value: the stored list when valid (catalogue order), else the seed. */
export function connectCountriesOf(stored: unknown): readonly string[] {
  return connectCountriesProblem(stored) === null
    ? CONNECT_COUNTRY_CATALOGUE.filter((c) => (stored as string[]).includes(c))
    : CONNECT_COUNTRIES;
}
