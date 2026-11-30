/**
 * @file dsl-rota-source.ts
 * @description The source of truth for safety's safeguarding lead rota (ACA-2929): who holds a
 * `dsl` grant in force in the caller's academy right now (not revoked, started, not expired), the
 * same set the drawer and the accept path read (`dslHolders`). Safety's rota check compares its
 * `dsl_rota` with this answer and repairs any drift.
 *
 * Purpose: let the rota be rebuilt from iam whatever happened to an event.
 * Boundary: internal (expose: false); the tenant comes from the caller's AuthData, never the
 * request; user ids only, never a name, a case or a child.
 * Runtime: Encore (iam service).
 * Governing contract: Linear ACA-2929.
 */
import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { dslHolders } from "./dsl-store";
import { getOrm } from "./orm";

/** Internal: the user ids holding a `dsl` grant in force in the caller's academy, sorted. */
export const safeguardingLeadHolders = api(
  { expose: false, auth: true, method: "POST", path: "/internal/iam/safeguarding-lead-holders" },
  async (): Promise<{ userIds: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const held = await withTenant(await getOrm(), a, (em) => dslHolders(em, new Date()));
      return { userIds: [...held].sort() };
    }),
);
