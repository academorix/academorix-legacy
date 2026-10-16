import { APIError } from "encore.dev/api";

import { instrumentProvider } from "../../lib/fakes";
import {
  fakeBillingProvider,
  overrideBillingProvider,
  restoreBillingProvider,
  type BillingProvider,
} from "./billing-provider";

/*
 * Laravel-style fake of Academorix's own subscription billing (Stripe Billing) for `encore test`:
 * every `BillingProvider` call is recorded and answered by the deterministic `fakeBillingProvider`
 * (checkout completes at once), unless scripted. Failures throw what the real provider throws.
 *
 *   const billing = fakeBilling();
 *   billing.failNext("card_declined", { method: "checkout" });
 *   billing.assertSent({ method: "checkout", arg: { plan: "pro" } });
 */
export function fakeBilling() {
  const fake = instrumentProvider<BillingProvider>("billing", fakeBillingProvider, {
    error: (reason) => APIError.unavailable(`billing provider: ${reason}`),
  });
  overrideBillingProvider(fake.provider);
  return { ...fake, restore: restoreBillingProvider };
}
