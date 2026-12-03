import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";
import { registerEdgeProof } from "#lib/rate-limit";
import { readAppSecret } from "#lib/secrets";

registerEdgeProof(() => readAppSecret(edgeWorkerSharedSecret));

import { readOnlyAuthExposed, readOnlyAuthInternal } from "#lib/read-only";
import { principalGuard } from "#lib/principal-guard";
import { edgeWorkerSharedSecret } from "./src/infra/secrets";

assertSelfhostBoot("config");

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
