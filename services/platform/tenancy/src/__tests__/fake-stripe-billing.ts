import { fakeCalls } from "@academorix/backend-kit/fake-recorder";
import { APIError } from "encore.dev/api";

import {
  fakeBillingProvider,
  overrideBillingProvider,
} from "../modules/billing/services/billing-provider.service";

/*
 * Stripe Billing fake for `encore test` (provider-fakes brief, step 2): every call to
 * `billingProvider()` is recorded with its typed request and answered by `fakeBillingProvider`.
 * `failNext("resource_missing", { method: "checkout" })` throws what the REST adapter throws
 * (`billing provider: <code>`).
 * Usage: `const billing = fakeStripeBilling(); … billing.calls("checkout"); afterEach(billing.restore)`.
 */
export function fakeStripeBilling() {
  const fake = fakeCalls("Stripe Billing call", fakeBillingProvider, (code: string) =>
    APIError.unavailable(`billing provider: ${code}`),
  );
  overrideBillingProvider(fake.impl);
  return { ...fake, restore: () => overrideBillingProvider(null) };
}
