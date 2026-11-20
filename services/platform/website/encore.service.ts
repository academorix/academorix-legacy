import { secret } from "encore.dev/config";
import { Service } from "encore.dev/service";

import { principalGuard } from "../../lib/principal-guard";
import { registerEdgeProof, retryAfterHeader } from "../../lib/rate-limit";
import { humanOnly, readOnlyAuthExposed, readOnlyAuthInternal } from "../../lib/read-only";
import { readAppSecret } from "../../lib/secrets";

/*
 * Proof for the client IP our own Workers forward (`lib/rate-limit.ts`): value set by a human,
 * read only through `readAppSecret`; unset = no forwarded IP is trusted.
 */
const edgeWorkerSharedSecret = secret("EdgeWorkerSharedSecret");
registerEdgeProof(() => readAppSecret(edgeWorkerSharedSecret));

/**
 * website — the public marketing site's controlled content, edited from Ops: promotions (announcement
 * bars, callouts, banners), status chips, providers and the versioned price catalogue. Global tables
 * (Academorix's own site, no tenant). Operator endpoints need the roster capability `website`; the
 * public endpoints (`/website/public/...`) have no sign-in, no personal data, are cacheable and rate
 * limited. It mounts neither `readOnlyGuard` nor `impersonationGuard`: it holds no academy data.
 * `humanOnly`: an academy API key can never call it.
 */
export default new Service("website", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    retryAfterHeader,
    humanOnly,
  ],
});
