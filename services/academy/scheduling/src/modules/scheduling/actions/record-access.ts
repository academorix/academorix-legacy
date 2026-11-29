import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { can, tenantCaller } from "../../../../../../lib/authz";
import { guard } from "../../../../../../lib/errors";
import { EventRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * Room admission for presence (spec 047, row 2.65): may the caller read this session in the
 * console? `console.access` at the session's scope, the Schedule board's check, so branch-limited
 * staff are refused another branch's sessions. Called by presence as the Member.
 */
export const sessionRecordAccess = api(
  { expose: false, auth: true, method: "POST", path: "/internal/scheduling/record-access" },
  async (req: { id: string }): Promise<{ readable: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        const e = await em
          .findOne(EventRow, { id: req.id as never }, { filters: { scope: false } })
          .catch(() => null);
        return { readable: !!e && can(a, "console.access", e.scopePath) };
      });
    }),
);
