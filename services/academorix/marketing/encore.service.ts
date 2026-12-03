import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import { registerEdgeProof, retryAfterHeader } from "#lib/rate-limit";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "#lib/read-only";
import { readAppSecret } from "#lib/secrets";
import { principalGuard } from "#lib/principal-guard";
import { edgeWorkerSharedSecret } from "./src/infra/secrets";

assertSelfhostBoot("marketing");

registerEdgeProof(() => readAppSecret(edgeWorkerSharedSecret));

/**
 * marketing (spec 048) — promotional messages, kept apart from operational communication:
 * campaigns and single sends, saved audiences (guardians and adult athletes only), templates
 * with allow-listed personalisation, the append-only consent ledger and unsubscribe, results
 * and reports, and the academy's marketing settings. Delivery is notifications' pipeline
 * (category `marketing`, one idempotency key per recipient × channel).
 */
export default new Service("marketing", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    retryAfterHeader,
    readOnlyGuard,
  ],
});
