import { Service } from "encore.dev/service";

import { impersonationGuard } from "../lib/impersonation";
import { readOnlyGuard } from "../lib/read-only";
import { supportRecorder } from "./support-recorder";

/**
 * tenancy — accounts, tenants (academies), business entities, each tenant's scope levels and
 * its scope tree (ltree). Creating a node goes provisioning → active; a sweeper reconciles
 * nodes left in provisioning.
 */
export default new Service("tenancy", {
  middlewares: [readOnlyGuard, impersonationGuard(supportRecorder)],
});
