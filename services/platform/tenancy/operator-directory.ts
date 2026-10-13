import { withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard } from "../../lib/errors";
import { TenantRow } from "./entities";
import { getOrm } from "./orm";
import { liveBranchCount, planOf, planUsageCounts } from "./plans";

/*
 * Internal, for the Support Service's Operator Console (spec 046, criteria 5.4 / 5.5): every
 * academy with its slug, status, plan and usage COUNTS — never a name of an athlete, guardian or
 * staff member. The registry is global; each academy's plan and branch count are read inside
 * that academy's own tenant context (RLS), one at a time. The Support Service checks the
 * Operator Flag before calling; this endpoint is not exposed.
 */

export interface OperatorDirectoryEntry {
  id: string;
  name: string;
  slug: string;
  status: string;
  /** The App Store review academy (`tenants.is_demo`): not a customer. */
  isDemo: boolean;
  plan: string | null;
  planStatus: string | null;
  branches: number | null;
  athletes: number | null;
  staffLogins: number | null;
}

export const operatorDirectory = api(
  { expose: false, method: "POST", path: "/internal/tenancy/operator-directory" },
  async (req: { limit?: number }): Promise<{ tenants: OperatorDirectoryEntry[] }> =>
    guard(async () => {
      const orm = await getOrm();
      const limit = Math.min(Math.max(req.limit ?? 200, 1), 500);
      const rows = await withGlobal(orm, (em) =>
        em.find(TenantRow, {}, { orderBy: { name: "asc" }, limit }),
      );
      const tenants: OperatorDirectoryEntry[] = [];
      for (const t of rows) {
        const id = t.id as string;
        const extra = await withTenant(orm, { tenantID: id }, async (em) => ({
          plan: await planOf(em),
          branches: await liveBranchCount(em),
          ...(await planUsageCounts(em)),
        })).catch(() => ({ plan: null, branches: null, athletes: null, staffLogins: null }));
        tenants.push({
          id,
          name: t.name,
          slug: t.slug,
          status: t.status,
          isDemo: t.isDemo,
          plan: extra.plan?.plan ?? null,
          planStatus: extra.plan?.status ?? null,
          branches: extra.branches,
          athletes: extra.athletes,
          staffLogins: extra.staffLogins,
        });
      }
      return { tenants };
    }),
);
