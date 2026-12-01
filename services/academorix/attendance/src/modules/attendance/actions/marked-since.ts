import { tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { isOwnerOrAdmin } from "../../../../../../platform/service-kit/relations";
import { MarkRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * Internal: which of these athletes have an attendance mark written since a time (ACA-688, the usage check of an athlete
 * import's undo, lead ruling 1c). People's undo keeps an athlete that took part in a session after the import. Ids only, never a
 * status, note or session. Owners and admins only (the undo's own rule); a mark the person has not been given (RSVP only) is not use.
 */

const MAX_ATHLETES = 500;

export const athletesMarkedSince = api(
  { expose: false, auth: true, method: "POST", path: "/internal/attendance/athletes-marked-since" },
  async (req: { athleteIds: string[]; since: string }): Promise<{ athleteIds: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!isOwnerOrAdmin(a))
        throw coded.permissionDenied(
          "attendance_import_owner_or_admin_only",
          "only an academy owner or admin can undo an import",
        );
      const ids = [...new Set(req.athleteIds)];
      if (ids.length > MAX_ATHLETES)
        throw coded.invalidArgument("attendance_most_athletes", `at most ${MAX_ATHLETES} athletes`);
      if (ids.some((id) => !tryFromPublicId("athlete", id)))
        throw coded.invalidArgument("attendance_athlete_not_found", "unknown athlete");
      const since = new Date(req.since);
      if (!Number.isFinite(since.getTime()))
        throw coded.invalidArgument("attendance_bad_since", "since is not a time");
      if (!ids.length) return { athleteIds: [] };
      return withTenant(await getOrm(), a, async (em) => {
        const marks = await em.find(
          MarkRow,
          {
            athleteId: { $in: ids },
            updatedAt: { $gte: since },
            status: { $ne: "rsvp" },
          },
          { fields: ["athleteId"], filters: { scope: false } },
        );
        return { athleteIds: [...new Set(marks.map((m) => m.athleteId))] };
      });
    }),
);
