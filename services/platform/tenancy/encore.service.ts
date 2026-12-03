import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import { impersonationGuard } from "#lib/impersonation";
import { registerEdgeProof, retryAfterHeader } from "#lib/rate-limit";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "#lib/read-only";
import { supportRecorder } from "./src/modules/tenancy/functions/support-recorder.function";
import { readAppSecret } from "#lib/secrets";
import { principalGuard } from "#lib/principal-guard";
import { edgeWorkerSharedSecret } from "./src/infra/secrets";

assertSelfhostBoot("tenancy");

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
