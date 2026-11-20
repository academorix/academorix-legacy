import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "../../lib/read-only";
import { supportRecorder } from "./support-recorder";
import { principalGuard } from "../../lib/principal-guard";

/**
 * structure — organizations, branches, teams hierarchy. Publishes structure-changed
 * events for denormalised copies.
 *
 * A team IS a scope node (tenancy owns the tree). Structure keeps the profile and the
 * organization/branch/region registry; seasons, windows and age rules are tenancy's (row 2.40).
 */
export default new Service("structure", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
