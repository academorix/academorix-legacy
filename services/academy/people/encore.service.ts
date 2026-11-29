import { secret } from "encore.dev/config";
import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import { registerEdgeProof, retryAfterHeader } from "../../lib/rate-limit";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "../../lib/read-only";
import { supportRecorder } from "./src/modules/people/functions/support-recorder";
import { readAppSecret } from "../../lib/secrets";
import { principalGuard } from "../../lib/principal-guard";

/*
 * Proof for the client IP our own Workers forward (`lib/rate-limit.ts`): value set by a human,
 * read only through `readAppSecret`; unset = no forwarded IP is trusted.
 */
const edgeWorkerSharedSecret = secret("EdgeWorkerSharedSecret");
registerEdgeProof(() => readAppSecret(edgeWorkerSharedSecret));

/**
 * people — athletes, guardians and guardian links, consents, document records (verify /
 * reject), enrollments, transfers (a state machine with approval), eligibility, CSV import,
 * the atomic create flow, the family's reads, and the enrollment / CRM pipeline (leads,
 * trials, registrations, waitlists, offers with expiry, swept on a schedule).
 */
export default new Service("people", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    retryAfterHeader,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
