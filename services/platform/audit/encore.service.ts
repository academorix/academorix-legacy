import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "../../lib/read-only";
import { supportRecorder } from "./src/modules/audit/functions/support-recorder";
import { principalGuard } from "../../lib/principal-guard";

/**
 * audit — the append-only, hash-chained audit log. Other services publish
 * `audit.recorded` (v1, events.ts); this service seals each event onto its tenant's chain.
 */
export default new Service("audit", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
