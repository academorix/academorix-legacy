import type { TelephonyAdapter, TelephonyVendor } from "./telephony";
import { fakeAdapter } from "./telephony-fake";
import { twilioAdapter } from "./telephony-twilio";
import { unifonicAdapter } from "./telephony-unifonic";

/*
 * The adapters behind the neutral telephony port (ACA-890). The call desk asks `pickTelephonyVendor`
 * which vendor is live and then talks only to `adapterFor(vendor)`: adding or swapping a vendor is a new
 * adapter here and nothing in the desk.
 */
const ADAPTERS: Readonly<Record<TelephonyVendor, TelephonyAdapter>> = {
  unifonic: unifonicAdapter,
  twilio: twilioAdapter,
  fake: fakeAdapter,
};

export const adapterFor = (vendor: TelephonyVendor): TelephonyAdapter => ADAPTERS[vendor];
