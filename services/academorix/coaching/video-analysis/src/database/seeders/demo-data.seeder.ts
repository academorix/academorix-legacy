import { api } from "encore.dev/api";

import {
  assertDemoSeedAllowed,
  countTenantRows,
  type DemoCoverageRequest,
  type DemoCoverageResponse,
} from "#lib/seed/tenant-data";
import { getOrm } from "../orm";

/*
 * Demo-world bookkeeping on this service's own database (services/platform/service-kit/seed/tenant-data.ts):
 * row counts per tenant-owned table for the seed coverage check and the demo top-up's own count
 * (tenancy/demo-topup.ts). Private; only where the seed policy allows demo data (local,
 * development, staging; never production). Counts only, never content.
 */

export const demoCoverage = api(
  { expose: false, method: "POST", path: "/internal/video/demo/coverage" },
  async (req: DemoCoverageRequest): Promise<DemoCoverageResponse> => {
    assertDemoSeedAllowed();
    return {
      service: "video-analysis",
      tables: await countTenantRows(await getOrm(), req.tenantIds),
    };
  },
);
