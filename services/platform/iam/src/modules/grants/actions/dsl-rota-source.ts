/**
 * @file dsl-rota-source.ts
 * @description The source of truth for safety's safeguarding lead rota (ACA-2929): who leads some
 * node of the caller's academy right now. Safety's rota check compares its `dsl_rota` with this
 * answer and repairs any drift.
 *
 * ACA-3088 (one source of truth, CTO rework ruling 2 Dec: grants ∩ scope): who counts is the shared
 * lead rule (`isSafeguardingLeadGrant` in @academorix/iam, through `rotaLeads` → `isRotaLeadGrant`),
 * the same function safety's rota decides each person with (`holdsDslNow`). A `dsl` grant in force
 * leads the cases inside its scope subtree, so a root lead and a branch lead are both on the rota;
 * which cases each one reads and hears about is decided per case, at the case's node, by the same
 * rule. A conditioned grant is not on the rota (with no case, its conditions can't hold). The drawer
 * and the accept path still ask the academy-wide question on the root (`dslHolders`).
 *
 * Purpose: let the rota be rebuilt from iam whatever happened to an event.
 * Boundary: internal (expose: false); the tenant comes from the caller's AuthData, never the
 * request; user ids only, never a name, a case or a child.
 * Runtime: Encore (iam service).
 * Governing contract: Linear ACA-2929, ACA-3088.
 */
import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../service-kit/authz";
import { guard } from "../../../../../service-kit/errors";
import { rotaLeads } from "./dsl-store";
import { getOrm } from "../../../database/orm";

/** Internal: the user ids leading some node of the caller's academy now (the rota), sorted. */
export const safeguardingLeadHolders = api(
  { expose: false, auth: true, method: "POST", path: "/internal/iam/safeguarding-lead-holders" },
  async (): Promise<{ userIds: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const held = await withTenant(await getOrm(), a, (em) => rotaLeads(em, new Date()));
      return { userIds: [...held].sort() };
    }),
);
