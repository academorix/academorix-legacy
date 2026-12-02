/*
 * Where Stripe offers Stripe Terminal (card readers and Tap to Pay on a phone) to an account: ONE place to change
 * (ACA-2792 wave h5). Read by commerce (services/pay/commerce/src/modules/commerce/actions/terminal.ts) against the country of the academy's own
 * Stripe account (`connect_accounts.country`), never against client input.
 *
 * Checked on 29 Nov 2026 against Stripe's documents:
 *   - docs.stripe.com/terminal/readers, "Global availability" (smart readers, the mobile readers Stripe Reader M2 and
 *     BBPOS WisePad 3, Tap to Pay), generally available rows only;
 *   - docs.stripe.com/terminal/payments/setup-reader/tap-to-pay (iPhone and Android "Availability").
 * Public preview countries (MX, HK, and GI for Tap to Pay on Android only) are left out until Stripe makes them
 * generally available.
 *
 * Neither the United Arab Emirates (AE) nor Qatar (QA) is listed in any of those tables, and Stripe opens no
 * accounts in Qatar. So the card terminal is built but OFF for every academy we serve today: commerce refuses a
 * connection token, a reader location and a card-present payment while the academy's Stripe account country is not
 * listed here, whatever the Ops switch says. Adding a country is a reviewed code change made after Stripe lists it,
 * with the date it was checked; it is never an operator setting.
 */

/** The date the list below was checked against Stripe's documents (ISO). */
export const STRIPE_TERMINAL_CHECKED_ON = "2026-11-29";

/** Countries (ISO 3166 alpha-2) where Stripe Terminal is generally available, sorted. AE and QA are not among them. */
export const STRIPE_TERMINAL_COUNTRIES: readonly string[] = Object.freeze([
  "AT",
  "AU",
  "BE",
  "BG",
  "CA",
  "CH",
  "CY",
  "CZ",
  "DE",
  "DK",
  "EE",
  "ES",
  "FI",
  "FR",
  "GB",
  "HR",
  "HU",
  "IE",
  "IT",
  "JP",
  "LI",
  "LT",
  "LU",
  "LV",
  "MT",
  "MY",
  "NL",
  "NO",
  "NZ",
  "PL",
  "PT",
  "RO",
  "SE",
  "SG",
  "SI",
  "SK",
  "US",
]);

/** Why Stripe Terminal is not offered to an academy: no Stripe account yet, or its country is not listed. */
export type StripeTerminalUnavailableReason = "no_account" | "country_not_offered";

/** Whether Stripe offers Terminal to an account of `country`, and why not. */
export type StripeTerminalAvailability =
  | { readonly available: true; readonly country: string }
  | { readonly available: false; readonly reason: StripeTerminalUnavailableReason };

/**
 * Whether Stripe offers Terminal to the academy's Stripe account, from that account's country (any case). Pure.
 *
 * @example
 * stripeTerminalAvailability("AE"); // { available: false, reason: "country_not_offered" }
 * stripeTerminalAvailability("gb"); // { available: true, country: "GB" }
 * stripeTerminalAvailability(null); // { available: false, reason: "no_account" }
 */
export function stripeTerminalAvailability(
  country: string | null | undefined,
): StripeTerminalAvailability {
  const code = (country ?? "").trim().toUpperCase();
  if (code === "") return { available: false, reason: "no_account" };
  return STRIPE_TERMINAL_COUNTRIES.includes(code)
    ? { available: true, country: code }
    : { available: false, reason: "country_not_offered" };
}
