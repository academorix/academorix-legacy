import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "../../lib/read-only";
import { supportRecorder } from "./support-recorder";

/**
 * scheduling — resources, recurring series and sessions (DST-safe), the conflict engine with
 * safety's ratio guard, RSVPs, ICS feeds, free/busy, and the `session-changed` event.
 */
export default new Service("scheduling", {
  middlewares: [
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
