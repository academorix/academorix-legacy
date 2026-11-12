import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "../../lib/read-only";
import { supportRecorder } from "./support-recorder";

/**
 * wearables — the Footbar integration: OAuth (PKCE, server-side code exchange), encrypted
 * tokens with single-flight refresh, the unsigned-webhook intake + re-fetch worker, session
 * matching and load, suggestion inputs for development, paid EPTS timelines (aggregates only)
 * and the weekly request-budget meter.
 */
export default new Service("wearables", {
  middlewares: [
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
