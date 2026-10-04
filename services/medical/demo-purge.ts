import { api } from "encore.dev/api";

import { purgeAllRows, type PurgeAllRequest, type PurgeAllResponse } from "../lib/seed/purge-all";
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
