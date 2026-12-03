import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import { registerEdgeProof, retryAfterHeader } from "#lib/rate-limit";
import { humanOnly, readOnlyAuthExposed, readOnlyAuthInternal } from "#lib/read-only";
import { readAppSecret } from "#lib/secrets";
import { principalGuard } from "#lib/principal-guard";
import { edgeWorkerSharedSecret } from "./src/infra/secrets";

assertSelfhostBoot("identity");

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
