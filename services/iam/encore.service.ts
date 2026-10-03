import { Service } from "encore.dev/service";

import { readOnlyGuard } from "../lib/read-only";

/**
 * iam — grants (a role or one permission on a scope path), the grants cache behind the
 * authHandler, and `check()` via @academorix/iam.
 */
export default new Service("iam", { middlewares: [readOnlyGuard] });
