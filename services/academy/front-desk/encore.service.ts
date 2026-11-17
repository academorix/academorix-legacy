import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "../../lib/read-only";
import { supportRecorder } from "./support-recorder";
import { principalGuard } from "../../lib/principal-guard";

/**
 * frontdesk — the reception board (arrivals per session; the desk records Arrived / Checked
 * in only), walk-in lookup, the visitor log (redacted 30 days after sign-out), day passes sold
 * as commerce orders, and the approvals inbox (a read model; decisions call the owner).
 */
export default new Service("frontdesk", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
