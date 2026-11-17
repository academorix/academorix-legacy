import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "../../lib/read-only";
import { supportRecorder } from "./support-recorder";
import { principalGuard } from "../../lib/principal-guard";

/**
 * webhooks — outbound webhooks (BL 20.29, ADR 0022): an academy's endpoints, the public event
 * catalog, Standard Webhooks signing, retries with backoff and the delivery log with replay.
 * Fans out from the owners' pub/sub events; payloads carry ids and non-personal facts only.
 */
export default new Service("webhooks", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
