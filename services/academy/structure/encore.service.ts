import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import { readOnlyGuard } from "../../lib/read-only";
import { supportRecorder } from "./support-recorder";

/**
 * structure — organizations, branches, teams hierarchy, seasons with registration
 * windows and age rules. Publishes season-changed, window-changed and age-rule-changed
 * events for denormalised copies.
 *
 * A team IS a scope node (tenancy owns the tree). Structure keeps the profile,
 * seasons, windows, age rules, and the organization/branch/region registry.
 */
export default new Service("structure", {
  middlewares: [readOnlyGuard, impersonationGuard(supportRecorder)],
});
