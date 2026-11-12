import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import { retryAfterHeader } from "../../lib/rate-limit";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "../../lib/read-only";
import { supportRecorder } from "./support-recorder";

/**
 * development — the player card (current values + assessment history per season), performance
 * tests (bulk atomic results, norms, PB detection), the card-suggestion queue (coach approval;
 * applied only when an assessment is saved), pathways (promotion opens a transfer in people),
 * scouting (restricted) and awards / certificates (the minors consent rule).
 */
export default new Service("development", {
  middlewares: [
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    retryAfterHeader,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
