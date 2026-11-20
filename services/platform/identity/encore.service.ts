import { secret } from "encore.dev/config";
import { Service } from "encore.dev/service";

import { registerEdgeProof, retryAfterHeader } from "../../lib/rate-limit";
import { humanOnly, readOnlyAuthExposed, readOnlyAuthInternal } from "../../lib/read-only";
import { readAppSecret } from "../../lib/secrets";
import { principalGuard } from "../../lib/principal-guard";

/*
 * Proof for the client IP our own Workers forward (`lib/rate-limit.ts`): value set by a human,
 * read only through `readAppSecret`; unset = no forwarded IP is trusted.
 */
const edgeWorkerSharedSecret = secret("EdgeWorkerSharedSecret");
registerEdgeProof(() => readAppSecret(edgeWorkerSharedSecret));

/**
 * identity — Better Auth (authentication only: credentials, sessions, passkeys, 2FA, magic
 * link, JWT/JWKS, bearer), persons and academy memberships, and the app's single authHandler.
 */
export default new Service("identity", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    retryAfterHeader,
    humanOnly,
  ],
});
