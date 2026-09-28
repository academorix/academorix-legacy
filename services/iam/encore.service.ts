import { Service } from "encore.dev/service";

/**
 * iam — grants (a role or one permission on a scope path), the grants cache behind the
 * authHandler, and `check()` via @academorix/iam.
 */
export default new Service("iam");
