import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../lib/authz";
import { guard } from "../../../../../../lib/errors";
import { loadViewer, visibleAthlete } from "../services/access";
import { getOrm } from "../../../database/orm";

/*
 * Room admission for presence (spec 047, row 2.65): may the caller read this athlete? The same
 * relation every athlete read uses (staff at the athlete's scope, a linked guardian, a coach of
 * one of its teams, the athlete themself). Called by presence as the Member, so AuthData rides
 * along; an unknown, other-tenant or unreadable athlete is simply `readable: false`.
 */
export const athleteRecordAccess = api(
  { expose: false, auth: true, method: "POST", path: "/internal/people/record-access" },
  async (req: { id: string }): Promise<{ readable: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        try {
          await visibleAthlete(em, await loadViewer(em, a), req.id);
          return { readable: true };
        } catch {
          return { readable: false };
        }
      });
    }),
);
