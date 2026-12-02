import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../service-kit/authz";
import { guard } from "../../../../../service-kit/errors";
import { storedBytes } from "./api.action";
import { getOrm } from "../../../database/orm";

/*
 * `POST /internal/files/storage-usage` — the bytes the session's academy keeps, counted exactly as
 * the upload check counts them against the plan's storage (`storedBytes`: quarantined files and
 * export files left out). For another service that has already decided who may see it: tenancy's
 * usage ledger (R1-73, ACA-840) answers billing managers only. Nothing is written; no file name,
 * owner or URL leaves.
 */
export const storageUsage = api(
  { expose: false, auth: true, method: "POST", path: "/internal/files/storage-usage" },
  async (): Promise<{ bytes: number }> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => ({ bytes: await storedBytes(em) }));
    }),
);
