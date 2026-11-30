import { Service } from "encore.dev/service";

import { impersonationGuard } from "#lib/impersonation";
import { registerEdgeProof, retryAfterHeader } from "#lib/rate-limit";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "#lib/read-only";
import { readAppSecret } from "#lib/secrets";
import { supportRecorder } from "./src/modules/iam/functions/support-recorder.function";
import { principalGuard } from "#lib/principal-guard";
import { edgeWorkerSharedSecret } from "./src/infra/secrets";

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
