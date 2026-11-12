import { Service } from "encore.dev/service";

import { retryAfterHeader } from "../../lib/rate-limit";
import { humanOnly, readOnlyAuthExposed, readOnlyAuthInternal } from "../../lib/read-only";

/**
 * identity — Better Auth (authentication only: credentials, sessions, passkeys, 2FA, magic
 * link, JWT/JWKS, bearer), persons and academy memberships, and the app's single authHandler.
 */
export default new Service("identity", {
  middlewares: [readOnlyAuthExposed, readOnlyAuthInternal, retryAfterHeader, humanOnly],
});
