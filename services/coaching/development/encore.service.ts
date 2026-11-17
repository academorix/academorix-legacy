import { secret } from "encore.dev/config";
import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import { registerEdgeProof, retryAfterHeader } from "../../lib/rate-limit";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "../../lib/read-only";
import { supportRecorder } from "./support-recorder";
import { readAppSecret } from "../../lib/secrets";
import { principalGuard } from "../../lib/principal-guard";

/*
 * Proof for the client IP our own Workers forward (`lib/rate-limit.ts`): value set by a human,
 * read only through `readAppSecret`; unset = no forwarded IP is trusted.
 */
const edgeWorkerSharedSecret = secret("EdgeWorkerSharedSecret");
registerEdgeProof(() => readAppSecret(edgeWorkerSharedSecret));

/**
 * development — the player card (current values + assessment history per season), performance
 * tests (bulk atomic results, norms, PB detection), the card-suggestion queue (coach approval;
 * applied only when an assessment is saved), pathways (promotion opens a transfer in people),
 * scouting (restricted) and awards / certificates (the minors consent rule).
 */
export default new Service("development", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    retryAfterHeader,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
