// Academorix file contract:
// Purpose: Reads the tenant's organizations and regions through the ORM and flags each with canManage for the adminStructure handler.
// Boundary: what structure-tree.service declares and nothing the rest of the structure module owns.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md
import type { ActionContext } from "#lib/kit/action";
import { can } from "#lib/authz";
import { OrganizationRow, RegionRow } from "../../../database/entities/entities";
import type { OrganizationWire, RegionWire } from "../functions/wire.function";

/**
 * Body of `adminStructure` (the generated wrapper in `api.ts` does the session, the permission and
 * the transaction): the tenant's organizations and regions, each flagged with `canManage`. The
 * permission is the same rule as GET /tenancy/structure (api-e2e, ACA-482: finance read the tree here).
 *
 * Seasons, registration windows, age rules and the rollover are owned by tenancy
 * (services/platform/identity/tenancy: console.ts, seasons-rules.ts, seasons-store.ts) — the one
 * `structure_seasons` the console, `tenantContext` and `season-changed` read (row 2.40).
 */
export async function adminStructureHandler({
  a,
  em,
}: ActionContext): Promise<{ organizations: OrganizationWire[]; regions: RegionWire[] }> {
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
}
