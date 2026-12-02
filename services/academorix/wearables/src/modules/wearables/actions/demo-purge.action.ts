// Academorix file contract:
// Purpose: The three internal purge endpoints (full wipe, review tenant, sample data) that clear this service's own database for the demo reset.
// Boundary: what demo-purge.action declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { api } from "encore.dev/api";

import {
  purgeAllRows,
  purgeReviewTenantRows,
  type PurgeAllRequest,
  type PurgeAllResponse,
  type PurgeReviewTenantRequest,
} from "#lib/seed/purge-all";
import {
  purgeSampleRows,
  type PurgeSampleRequest,
  type PurgeSampleResponse,
} from "#lib/seed/sample-data";
import { getOrm } from "../../../database/orm";

/*
 * `purgeAll` — the full wipe of this service's own database for `POST /ops/reset-demo`
 * (services/platform/service-kit/seed/purge-all.ts): every row of every app table, tenant by tenant inside
 * `withTenant` (RLS stays FORCE), then the global tables; schema and migrations kept.
 * Private; refused (not_found) in production, always, whatever the caller.
 */
export const purgeAll = api(
  { expose: false, method: "POST", path: "/internal/wearables/demo/purge-all" },
  async (req: PurgeAllRequest): Promise<PurgeAllResponse> =>
    purgeAllRows("wearables", await getOrm(), req),
);

/**
 * `purgeReviewTenant` — the App Store review academy's refresh (tenancy/review-run.ts): that one
 * tenant's rows only, `WHERE tenant_id = …` on every statement; the slug is asserted first. The
 * one purge allowed in production. Private.
 */
export const purgeReviewTenant = api(
  { expose: false, method: "POST", path: "/internal/wearables/demo/purge-review" },
  async (req: PurgeReviewTenantRequest): Promise<PurgeAllResponse> =>
    purgeReviewTenantRows("wearables", await getOrm(), req),
);

/**
 * `purgeSample` — "Remove sample data" (tenancy/sample.ts): only the rows of this tenant that
 * reference a registered sample id (services/platform/service-kit/seed/sample-data.ts). Private; runs everywhere.
 */
export const purgeSample = api(
  { expose: false, method: "POST", path: "/internal/wearables/sample/purge" },
  async (req: PurgeSampleRequest): Promise<PurgeSampleResponse> =>
    purgeSampleRows("wearables", await getOrm(), req),
);
