import { secret } from "encore.dev/config";
import { Service } from "encore.dev/service";

import { registerEdgeProof, retryAfterHeader } from "../../lib/rate-limit";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "../../lib/read-only";
import { readAppSecret } from "../../lib/secrets";
import { principalGuard } from "../../lib/principal-guard";

/*
 * Proof for the client IP our own Workers forward (`lib/rate-limit.ts`): value set by a human,
 * read only through `readAppSecret`; unset = no forwarded IP is trusted.
 */
const edgeWorkerSharedSecret = secret("EdgeWorkerSharedSecret");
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
