import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import { retryAfterHeader } from "../../lib/rate-limit";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "../../lib/read-only";
import { supportRecorder } from "./support-recorder";

/**
 * people — athletes, guardians and guardian links, consents, document records (verify /
 * reject), enrollments, transfers (a state machine with approval), eligibility, CSV import,
 * the atomic create flow, the family's reads, and the enrollment / CRM pipeline (leads,
 * trials, registrations, waitlists, offers with expiry, swept on a schedule).
 */
export default new Service("people", {
  middlewares: [
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    retryAfterHeader,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
