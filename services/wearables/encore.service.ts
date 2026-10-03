import { Service } from "encore.dev/service";

import { readOnlyGuard } from "../lib/read-only";

/**
 * wearables — the Footbar integration: OAuth (PKCE, server-side code exchange), encrypted
 * tokens with single-flight refresh, the unsigned-webhook intake + re-fetch worker, session
 * matching and load, suggestion inputs for development, paid EPTS timelines (aggregates only)
 * and the weekly request-budget meter.
 */
export default new Service("wearables", { middlewares: [readOnlyGuard] });
