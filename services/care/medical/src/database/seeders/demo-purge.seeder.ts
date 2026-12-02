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
import { getOrm } from "../orm";

/*
 * `purgeAll` — the full wipe of this service's own database for `POST /ops/reset-demo`
 * (services/platform/service-kit/seed/purge-all.ts): every row of every app table, tenant by tenant inside
 * `withTenant` (RLS stays FORCE), then the global tables; schema and migrations kept.
 * Private; refused (not_found) in production, always, whatever the caller.
 */
export const purgeAll = api(
  { expose: false, method: "POST", path: "/internal/medical/demo/purge-all" },
  async (req: PurgeAllRequest): Promise<PurgeAllResponse> =>
    purgeAllRows("medical", await getOrm(), req, { restrictedSettings: ["app.medical_clinical"] }),
);

/**
 * `purgeReviewTenant` — the App Store review academy's refresh (tenancy/review-run.ts): that one
 * tenant's rows only, `WHERE tenant_id = …` on every statement; the slug is asserted first. The
 * one purge allowed in production. Private.
 */
export const purgeReviewTenant = api(
  { expose: false, method: "POST", path: "/internal/medical/demo/purge-review" },
  async (req: PurgeReviewTenantRequest): Promise<PurgeAllResponse> =>
    purgeReviewTenantRows("medical", await getOrm(), req, {
      restrictedSettings: ["app.medical_clinical"],
    }),
);

/**
 * `purgeSample` — "Remove sample data" (tenancy/sample.ts): only the rows of this tenant that
 * reference a registered sample id (services/platform/service-kit/seed/sample-data.ts). Private; runs everywhere.
 */
export const purgeSample = api(
  { expose: false, method: "POST", path: "/internal/medical/sample/purge" },
  async (req: PurgeSampleRequest): Promise<PurgeSampleResponse> =>
    purgeSampleRows("medical", await getOrm(), req, {
      restrictedSettings: ["app.medical_clinical"],
    }),
);
