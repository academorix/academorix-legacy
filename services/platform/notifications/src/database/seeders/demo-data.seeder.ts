import { api } from "encore.dev/api";

import {
  assertDemoSeedAllowed,
  countTenantRows,
  type DemoCoverageRequest,
  type DemoCoverageResponse,
} from "#lib/seed/tenant-data";
import { getOrm } from "../orm";
import { resolveShortLink } from "../../modules/notifications/actions/short-links.action";

/*
 * Demo-world bookkeeping on this service's own database (services/platform/service-kit/seed/tenant-data.ts):
 * row counts per tenant-owned table for the seed coverage check. Private; only where the seed policy allows
 * demo data (local, development, staging — never production). Counts only, never content.
 */

/**
 * Tables that are empty by design once seeded: `provider_credentials` is the former BYO SMS store,
 * moved into settings secret keys (row 2.8, sms-config.ts) — every write now deletes its row.
 * shortcut: drop the entry together with the table once no legacy rows remain.
 */
const LEGACY_TABLES: ReadonlySet<string> = new Set(["provider_credentials"]);

export const demoCoverage = api(
  { expose: false, method: "POST", path: "/internal/notifications/demo/coverage" },
  async (req: DemoCoverageRequest): Promise<DemoCoverageResponse> => {
    assertDemoSeedAllowed();
    return {
      service: "notifications",
      tables: (await countTenantRows(await getOrm(), req.tenantIds)).filter(
        (t) => !LEGACY_TABLES.has(t.table),
      ),
    };
  },
);

/**
 * A scan of one of the academy's short links, through the resolver `GET /go/:code` runs (the
 * demo world has no phone to tap it): today's (code, day) count goes up by one.
 */
export const seedDemoShortLinkScan = api(
  { expose: false, method: "POST", path: "/internal/notifications/demo/short-link-scan" },
  async (req: { code: string }): Promise<{ status: number }> => {
    assertDemoSeedAllowed();
    return { status: (await resolveShortLink(req.code, new Date())).status };
  },
);
