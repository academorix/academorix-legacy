// Academorix file contract:
// Purpose: Declares the private demo coverage endpoint that counts this service's tenant-owned rows per table where demo data is allowed.
// Boundary: what demo-data.action declares and nothing the rest of the boards module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { api } from "encore.dev/api";

import {
  assertDemoSeedAllowed,
  countTenantRows,
  type DemoCoverageRequest,
  type DemoCoverageResponse,
} from "../../../../../../lib/seed/tenant-data";
import { getOrm } from "../../../../orm";

/*
 * Demo-world bookkeeping on this service's own database (services/lib/seed/tenant-data.ts):
 * row counts per tenant-owned table for the seed coverage check. Private; only where the seed policy allows
 * demo data (local, development, staging — never production). Counts only, never content.
 */

export const demoCoverage = api(
  { expose: false, method: "POST", path: "/internal/studio/demo/coverage" },
  async (req: DemoCoverageRequest): Promise<DemoCoverageResponse> => {
    assertDemoSeedAllowed();
    return { service: "studio", tables: await countTenantRows(await getOrm(), req.tenantIds) };
  },
);
