import { Service } from "encore.dev/service";

import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "../../lib/read-only";
import { principalGuard } from "../../lib/principal-guard";

/**
 * onboarding — spec 045. The journey runs (a member's personal setup, an academy's first run),
 * their drafts and the "start with sample data" loads. It stores progress only: every setting a
 * step configures is written by its owner (tenancy, notifications, iam, settings) through the
 * owner's API with a per-record idempotency key, and the sample data itself is generated and
 * removed by tenancy's sample engine (`tenancy.seedSampleTenant` / `removeSampleData`).
 */
export default new Service("onboarding", {
  middlewares: [principalGuard, readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard],
});
