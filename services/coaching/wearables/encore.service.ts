import { secret } from "encore.dev/config";
import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "../../lib/read-only";
import { supportRecorder } from "./support-recorder";
import { registerEdgeProof } from "../../lib/rate-limit";
import { readAppSecret } from "../../lib/secrets";
import { principalGuard } from "../../lib/principal-guard";

/*
 * Proof for the client IP our own Workers forward (`lib/rate-limit.ts`): value set by a human,
 * read only through `readAppSecret`; unset = no forwarded IP is trusted.
 */
const edgeWorkerSharedSecret = secret("EdgeWorkerSharedSecret");
registerEdgeProof(() => readAppSecret(edgeWorkerSharedSecret));

/**
 * wearables — the Footbar integration: OAuth (PKCE, server-side code exchange), encrypted
 * tokens with single-flight refresh, the unsigned-webhook intake + re-fetch worker, session
 * matching and load, suggestion inputs for development, paid EPTS timelines (aggregates only)
 * and the weekly request-budget meter.
 */
export default new Service("wearables", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
