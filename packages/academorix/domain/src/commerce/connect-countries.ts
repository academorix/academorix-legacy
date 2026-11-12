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
