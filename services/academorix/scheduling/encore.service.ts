import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import { impersonationGuard } from "#lib/impersonation";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "#lib/read-only";
import { supportRecorder } from "./src/modules/scheduling/functions/support-recorder.function";
import { registerEdgeProof } from "#lib/rate-limit";
import { readAppSecret } from "#lib/secrets";
import { principalGuard } from "#lib/principal-guard";
import { edgeWorkerSharedSecret } from "./src/infra/secrets";

assertSelfhostBoot("scheduling");

registerEdgeProof(() => readAppSecret(edgeWorkerSharedSecret));

/**
 * scheduling — resources, recurring series and sessions (DST-safe), the conflict engine with
 * safety's ratio guard, RSVPs, ICS feeds, free/busy, and the `session-changed` event.
 */
export default new Service("scheduling", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
