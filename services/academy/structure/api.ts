import { withTenant } from "@academorix/db";
import { can, requirePermission, tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { api } from "encore.dev/api";

import { getOrm } from "./orm";
import { OrganizationRow, RegionRow } from "./entities";
import type { OrganizationWire, RegionWire } from "./wire";

/*
 * Seasons, registration windows, age rules and the rollover are owned by tenancy
 * (services/platform/tenancy: console.ts, seasons-rules.ts, seasons-store.ts) — the one
 * `structure_seasons` the console, `tenantContext` and `season-changed` read (row 2.40).
 */

// ============================================================================
// Structure Tree API
// ============================================================================

/**
 * List the tenant's structure tree (organizations → branches → teams).
 */
export const adminStructure = api(
  { expose: true, auth: true, method: "GET", path: "/admin/structure" },
  async (): Promise<{ organizations: OrganizationWire[]; regions: RegionWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      // Same rule as GET /tenancy/structure (api-e2e, ACA-482: finance read the tree here).
      requirePermission(a, "structure.view", null);
      const orm = await getOrm();

      return withTenant(orm, a, async (em) => {
        const [orgRows, regionRows] = await Promise.all([
          em.find(OrganizationRow, {}),
          em.find(RegionRow, {}),
        ]);

        const canManage = can(a, "structure.edit", null);

        return {
          organizations: orgRows.map((o) => ({
            scopeId: o.scopeId,
            name: o.name,
            isDefault: o.isDefault,
            canManage,
          })),
          regions: regionRows.map((r) => ({
            id: r.id,
            name: r.name,
            currency: r.currency,
            taxRate: r.taxRate,
            countries: r.countries,
            canManage,
          })),
        };
      });
    }),
);
