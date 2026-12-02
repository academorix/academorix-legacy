/**
 * @file dsl-rota-source.ts
 * @description The source of truth for safety's safeguarding lead rota (ACA-2929): who holds a
 * `dsl` grant in force in the caller's academy right now (not revoked, started, not expired), the
 * same set the drawer and the accept path read (`dslHolders`: academy-wide and unconditioned since
 * ACA-2910, so the academy root path is read from tenancy). Safety's rota check compares its
 * `dsl_rota` with this answer and repairs any drift.
 *
 * ACA-3088 (one source of truth): who counts is the shared lead rule (`isSafeguardingLeadGrant` in
 * @academorix/iam, through `dslHolders` → `isDslHolderGrant`), the same function safety's rota
 * decides each person with (`holdsDslNow`), on the same academy root (tenancy's `rootScope`). There
 * is no second list and no second rule: a `dsl` grant on a branch or with a condition is a lead in
 * neither service.
 *
 * Purpose: let the rota be rebuilt from iam whatever happened to an event.
 * Boundary: internal (expose: false); the tenant comes from the caller's AuthData, never the
 * request; user ids only, never a name, a case or a child.
 * Runtime: Encore (iam service).
 * Governing contract: Linear ACA-2929, ACA-3088.
 */
import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import { tenantCaller } from "../../../../../service-kit/authz";
import { guard } from "../../../../../service-kit/errors";
import { dslHolders } from "./dsl-store";
import { getOrm } from "../../../database/orm";

/** Internal: the user ids holding a `dsl` grant in force in the caller's academy, sorted. */
export const safeguardingLeadHolders = api(
  { expose: false, auth: true, method: "POST", path: "/internal/iam/safeguarding-lead-holders" },
  async (): Promise<{ userIds: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      // ACA-2910: only an academy-wide, unconditioned `dsl` grant is a holder, read on the root.
      const root = await tenancy.rootScope();
      const held = await withTenant(await getOrm(), a, (em) =>
        dslHolders(em, root.path, new Date()),
      );
      return { userIds: [...held].sort() };
    }),
);
