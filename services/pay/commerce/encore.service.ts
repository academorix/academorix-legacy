import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import { impersonationGuard } from "#lib/impersonation";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "#lib/read-only";
import { supportRecorder } from "./src/modules/commerce/functions/support-recorder.function";
import { principalGuard } from "#lib/principal-guard";

assertSelfhostBoot("commerce");

/**
 * commerce — the one double-entry ledger (balances derived, never stored), invoices with VAT by
 * the scope's business entity, orders, refunds (threshold + four eyes), wallet credit (FIFO by
 * expiry), returns, disputes, resolution cases, discounts, instalment plans, dunning, desk
 * payments, ZATCA invoice data, Stripe PaymentIntents + the signed webhook.
 */
export default new Service("commerce", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
