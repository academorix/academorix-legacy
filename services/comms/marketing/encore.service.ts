import { Service } from "encore.dev/service";

import { retryAfterHeader } from "../../lib/rate-limit";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "../../lib/read-only";

/**
 * marketing (spec 048) — promotional messages, kept apart from operational communication:
 * campaigns and single sends, saved audiences (guardians and adult athletes only), templates
 * with allow-listed personalisation, the append-only consent ledger and unsubscribe, results
 * and reports, and the academy's marketing settings. Delivery is notifications' pipeline
 * (category `marketing`, one idempotency key per recipient × channel).
 */
export default new Service("marketing", {
  middlewares: [readOnlyAuthExposed, readOnlyAuthInternal, retryAfterHeader, readOnlyGuard],
});
