import { secret } from "encore.dev/config";
import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import { registerEdgeProof, retryAfterHeader } from "../../lib/rate-limit";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "../../lib/read-only";
import { readAppSecret } from "../../lib/secrets";
import { supportRecorder } from "./src/modules/iam/functions/support-recorder";
import { principalGuard } from "../../lib/principal-guard";

/*
 * Proof for the client IP our own Workers forward (`lib/rate-limit.ts`), for the invite-link
 * limits (ACA-2144): value set by a human, read only through `readAppSecret`; unset = no
 * forwarded IP is trusted.
 */
const edgeWorkerSharedSecret = secret("EdgeWorkerSharedSecret");
registerEdgeProof(() => readAppSecret(edgeWorkerSharedSecret));

/**
 * iam — grants (a role or one permission on a scope path), the grants cache behind the
 * authHandler, and `check()` via @academorix/iam.
 */
export default new Service("iam", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    retryAfterHeader,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
