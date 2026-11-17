import { Service } from "encore.dev/service";

import { humanOnly, readOnlyAuthExposed, readOnlyAuthInternal } from "../../lib/read-only";
import { principalGuard } from "../../lib/principal-guard";

/**
 * support — consented, audited support access (spec 046): Support Grants (account / academy,
 * time-boxed, revocable), Impersonation Sessions and every request served in them, the operator
 * roster, Support Tickets, route help and the Intercom identity hash for console staff.
 *
 * It mounts neither `readOnlyGuard` (granting support must work while an academy is read-only)
 * nor `impersonationGuard` (an Impersonation Session can never manage support access itself —
 * refused in code — and the requests it serves are recorded here directly).
 * It does mount `humanOnly`: granting support access is a person's consent act, so an academy
 * API key (even a write key) can never grant, revoke or open tickets.
 */
export default new Service("support", {
  middlewares: [principalGuard, readOnlyAuthExposed, readOnlyAuthInternal, humanOnly],
});
