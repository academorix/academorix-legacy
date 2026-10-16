import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import { retryAfterHeader } from "../../lib/rate-limit";
import { readOnlyGuard } from "../../lib/read-only";
import { supportRecorder } from "./support-recorder";

/**
 * tenancy — accounts, tenants (academies), business entities, each tenant's scope levels and
 * its scope tree (ltree). Creating a node goes provisioning → active through the durable
 * `provision-scope-node` workflow (workflows.ts, @academorix/workflows).
 */
export default new Service("tenancy", {
  middlewares: [retryAfterHeader, readOnlyGuard, impersonationGuard(supportRecorder)],
});
