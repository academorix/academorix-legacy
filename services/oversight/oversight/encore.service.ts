import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import { principalGuard } from "../../platform/service-kit/principal-guard";
import { retryAfterHeader } from "../../platform/service-kit/rate-limit";
import { readOnlyAuthExposed, readOnlyAuthInternal } from "../../platform/service-kit/read-only";

assertSelfhostBoot("oversight");

/**
 * oversight: the backend of the authorities' command centre (ACA-845; CTO ruling of 26 Nov: its own
 * product group, `services/oversight/`, not one of the seven shared groups). An authority is a realm,
 * not a tenant: an official's session is an authority principal with no tenant, grants or scope, and
 * every table here sits under RLS on `authority_id` (authority-context.ts).
 *
 * Middlewares, in order:
 *
 *   - `principalGuard` first, like every service: it refuses an authority principal on anything not
 *     tagged `authority` or `personal`. Every exposed endpoint here is tagged `authority` and calls
 *     `authorityCaller()`, which refuses everyone else (an academy member, an operator, a key).
 *   - `readOnlyAuthExposed` / `readOnlyAuthInternal`: system-job AuthData may read and write nothing.
 *   - `retryAfterHeader`: the `Retry-After` header on a `rate_limited` answer.
 *   - NOT mounted: `readOnlyGuard` (a TENANT's read-only state, which an authority never has) and
 *     `impersonationGuard` (nobody impersonates an official).
 */
export default new Service("oversight", {
  middlewares: [principalGuard, readOnlyAuthExposed, readOnlyAuthInternal, retryAfterHeader],
});
