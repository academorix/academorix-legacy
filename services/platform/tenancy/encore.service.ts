import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import { retryAfterHeader } from "../../lib/rate-limit";
import { readOnlyGuard } from "../../lib/read-only";
import { supportRecorder } from "./support-recorder";

/**
 * tenancy — accounts, tenants (academies), business entities, each tenant's scope levels and
 * its scope tree (ltree). Creating a node goes provisioning → active through a durable
 * `provision-scope-node` workflow run (workflows.ts, BL 14.15).
 */
export default new Service("tenancy", {
  middlewares: [retryAfterHeader, readOnlyGuard, impersonationGuard(supportRecorder)],
});
