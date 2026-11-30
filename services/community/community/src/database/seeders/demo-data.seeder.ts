import { api } from "encore.dev/api";

import {
  assertDemoSeedAllowed,
  countTenantRows,
  type DemoDataOptions,
  type DemoCoverageRequest,
  type DemoCoverageResponse,
} from "#lib/seed/tenant-data";
import { getOrm } from "../orm";

/*
 * Demo-world bookkeeping on this service's own database (services/platform/service-kit/seed/tenant-data.ts):
 * row counts per tenant-owned table for the seed coverage check. Private; only where the seed policy allows
 * demo data (local, development, staging — never production). Counts only, never content.
 */

/** post_versions' RESTRICTIVE policy setting (review S4), so the count sees those rows. */
const OPTIONS: DemoDataOptions = { restrictedSettings: ["app.community_oversight"] };

export const demoCoverage = api(
  { expose: false, method: "POST", path: "/internal/community/demo/coverage" },
  async (req: DemoCoverageRequest): Promise<DemoCoverageResponse> => {
    assertDemoSeedAllowed();
    return {
      service: "community",
      tables: await countTenantRows(await getOrm(), req.tenantIds, OPTIONS),
    };
  },
);
