import { assertLtreePath, fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { getOrm } from "./orm";

/*
 * Internal: does this academy have any invoice at or under a scope node? Tenancy asks before it
 * lets a region's currency change (an invoice keeps the currency it was issued in, so changing
 * the region's currency under existing invoices would orphan them). A yes / no only: no ids,
 * amounts or names leave commerce. Tenant from AuthData; the predicate is explicit as well as RLS.
 */
export const hasInvoicesUnder = api(
  { expose: false, auth: true, method: "POST", path: "/internal/commerce/invoices/exist-under" },
  async (req: { scopePath: string }): Promise<{ exists: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      const path = assertLtreePath(req.scopePath);
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<{ found: boolean }[]>(
          `SELECT EXISTS (
             SELECT 1 FROM invoices WHERE tenant_id = ?::uuid AND scope_path <@ ?::ltree
           ) AS found`,
          [fromPublicId("tenant", a.tenantID), path],
        ),
      );
      return { exists: rows[0]?.found === true };
    }),
);
