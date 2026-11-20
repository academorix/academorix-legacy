import { secret } from "encore.dev/config";
import { Service } from "encore.dev/service";
import { registerEdgeProof } from "../../lib/rate-limit";
import { readAppSecret } from "../../lib/secrets";

/*
 * Proof for the client IP our own Workers forward (`lib/rate-limit.ts`): value set by a human,
 * read only through `readAppSecret`; unset = no forwarded IP is trusted.
 */
const edgeWorkerSharedSecret = secret("EdgeWorkerSharedSecret");
registerEdgeProof(() => readAppSecret(edgeWorkerSharedSecret));

import { readOnlyAuthExposed, readOnlyAuthInternal } from "../../lib/read-only";
import { principalGuard } from "../../lib/principal-guard";

/**
 * config — remote configuration (spec 042). Owns release policy, platform status and feature-flag
 * overrides (global / tenant / user over the coded catalogue in `@academorix/api` flags.ts) and
 * composes the two payloads every client reads first: the public `GET /config/bootstrap` and the
 * signed-in `GET /me/config`, both ETag-validated. Everything else in the payloads is read from
 * the services that own it (tenancy, iam, commerce) through `~encore/clients`.
 *
 * No read-only guard: the read endpoints are reads, and the only writes are operator endpoints
 * (`expose: false`) that act on the platform, not on an academy's data.
 */
export default new Service("config", {
  middlewares: [principalGuard, readOnlyAuthExposed, readOnlyAuthInternal],
});
