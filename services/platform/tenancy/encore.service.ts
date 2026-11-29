import { secret } from "encore.dev/config";
import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import { registerEdgeProof, retryAfterHeader } from "../../lib/rate-limit";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "../../lib/read-only";
import { supportRecorder } from "./src/modules/tenancy/functions/support-recorder";
import { readAppSecret } from "../../lib/secrets";
import { principalGuard } from "../../lib/principal-guard";

/*
 * Proof for the client IP our own Workers forward (`lib/rate-limit.ts`): value set by a human,
 * read only through `readAppSecret`; unset = no forwarded IP is trusted.
 */
const edgeWorkerSharedSecret = secret("EdgeWorkerSharedSecret");
registerEdgeProof(() => readAppSecret(edgeWorkerSharedSecret));

/**
 * tenancy — accounts, tenants (academies), business entities, each tenant's scope levels and
 * its scope tree (ltree). Creating a node goes provisioning → active through a durable
 * `provision-scope-node` workflow run (workflows.ts, BL 14.15).
 */
export default new Service("tenancy", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    retryAfterHeader,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
