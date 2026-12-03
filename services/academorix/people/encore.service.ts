import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import { impersonationGuard } from "#lib/impersonation";
import { registerEdgeProof, retryAfterHeader } from "#lib/rate-limit";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "#lib/read-only";
import { supportRecorder } from "./src/modules/people/functions/support-recorder.function";
import { readAppSecret } from "#lib/secrets";
import { principalGuard } from "#lib/principal-guard";
import { edgeWorkerSharedSecret } from "./src/infra/secrets";

assertSelfhostBoot("people");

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
