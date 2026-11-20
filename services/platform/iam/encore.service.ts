import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "../../lib/read-only";
import { supportRecorder } from "./support-recorder";
import { principalGuard } from "../../lib/principal-guard";

/**
 * iam — grants (a role or one permission on a scope path), the grants cache behind the
 * authHandler, and `check()` via @academorix/iam.
 */
export default new Service("iam", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
