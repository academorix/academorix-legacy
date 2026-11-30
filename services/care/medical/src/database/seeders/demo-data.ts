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

/** safety's / medical's RESTRICTIVE policy setting, so the count sees those rows. */
const OPTIONS: DemoDataOptions = { restrictedSettings: ["app.medical_clinical"] };

export const demoCoverage = api(
  { expose: false, method: "POST", path: "/internal/medical/demo/coverage" },
  async (req: DemoCoverageRequest): Promise<DemoCoverageResponse> => {
    assertDemoSeedAllowed();
    return {
      service: "medical",
      tables: await countTenantRows(await getOrm(), req.tenantIds, OPTIONS),
    };
  },
);
