import { CONNECT_COUNTRIES, connectCountriesOf } from "@academorix/domain";
import { settings } from "~encore/clients";

import { createPlatformValue } from "../../../../../../lib/platform-value";

/*
 * The countries where an academy may connect Stripe (`markets.connect.countries`, Ops > Platform
 * settings): the platform setting, with `CONNECT_COUNTRIES` (domain) as the seed and the fallback.
 * Read by the card-payment gate (api-connect.ts); a minute's cache per process.
 */
const countries = createPlatformValue<readonly string[]>(
  (keys) => settings.platformValues({ keys }),
  "markets.connect.countries",
  connectCountriesOf,
  CONNECT_COUNTRIES,
);

export const connectCountries = countries.value;
/** Test seam (`encore test` only). */
export const connectCountriesForTest = countries.pin;

/** Whether card payments are offered in `country` (ISO alpha-2, any case). */
export async function connectCountryOn(country: string | null | undefined): Promise<boolean> {
  return !!country && (await connectCountries()).includes(country.toUpperCase());
}
