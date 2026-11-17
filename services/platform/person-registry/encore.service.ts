import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "../../lib/read-only";
import { supportRecorder } from "./support-recorder";
import { principalGuard } from "../../lib/principal-guard";

/**
 * person-registry — the Academorix ID (Global ID): a platform-level registry OUTSIDE every
 * tenant, holding only the ID, a DOB hash and the home tenant pointer. Lookups answer `{found}`
 * only; link requests need the family's consent (field allowlist; medical / safeguarding never).
 *
 * BLOCKED on the data-residency decision: every endpoint answers failed_precondition unless
 * `personRegistryEnabled` (lib/env-config.ts) is true (tests run with it enabled).
 */
export default new Service("person-registry", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
