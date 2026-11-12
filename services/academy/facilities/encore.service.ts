import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "../../lib/read-only";
import { supportRecorder } from "./support-recorder";

/**
 * facilities — spaces on top of scheduling's resources: opening hours, pricing, public
 * booking rules, sub-divisions, blackouts / maintenance, and bookings (holds + hires) checked
 * against scheduling's sessions by the same conflict engine.
 */
export default new Service("facilities", {
  middlewares: [
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
