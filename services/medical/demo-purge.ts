import { api } from "encore.dev/api";

import {
  purgeAllRows,
  purgeReviewTenantRows,
  type PurgeAllRequest,
  type PurgeAllResponse,
  type PurgeReviewTenantRequest,
} from "../lib/seed/purge-all";
import { getOrm } from "./orm";

/*
 * `purgeAll` — the full wipe of this service's own database for `POST /ops/reset-demo`
 * (services/lib/seed/purge-all.ts): every row of every app table, tenant by tenant inside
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
