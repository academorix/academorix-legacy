import { withTenant } from "@academorix/db";
import { planRollover, checkRollover, parseId } from "@academorix/domain";
import { requirePermission, tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { api, APIError } from "encore.dev/api";

import { getOrm } from "./orm";
import { SeasonRow, TeamProfileRow } from "./entities";
import { seasonStatus, sportKey, teamLevel } from "./season-status";

/**
 * Plan teams rolling from one season to another.
 */
export const adminRolloverPreview = api(
  { expose: true, auth: true, method: "POST", path: "/admin/rollover/preview" },
  async (req: {
    fromSeasonId: string;
    toSeasonId: string;
  }): Promise<{
    items: Array<{
      sourceTeamId: string;
      sourceName: string;
      action: "create" | "skip";
      reason: string | null;
      name: string;
      ageGroup: string;
      sportKey: string;
      branchScopeId: string;
      level: string;
      capacity: number;
    }>;
  }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "structure.edit", null);

      const fromSeasonId = parseId("season", req.fromSeasonId);
      const toSeasonId = parseId("season", req.toSeasonId);

      const orm = await getOrm();

      return withTenant(orm, a, async (em) => {
        const [fromSeason, toSeason] = await Promise.all([
          em.findOneOrFail(SeasonRow, { id: fromSeasonId }),
          em.findOneOrFail(SeasonRow, { id: toSeasonId }),
        ]);

        const reason = checkRollover(
          {
            id: fromSeasonId,
            name: fromSeason.name,
            startsOn: fromSeason.startsOn,
            organizationScopeId: fromSeason.organizationScopeId,
            status: seasonStatus(fromSeason.status),
          },
          {
            id: toSeasonId,
            name: toSeason.name,
            startsOn: toSeason.startsOn,
            organizationScopeId: toSeason.organizationScopeId,
            status: seasonStatus(toSeason.status),
          },
        );

        if (reason) throw APIError.failedPrecondition(reason);

        const teams = await em.find(TeamProfileRow, {
          seasonId: fromSeasonId,
        });

        const existingInTarget = await em.find(TeamProfileRow, {
          seasonId: toSeasonId,
        });

        const items = planRollover(
          teams.map((t) => ({
            id: t.teamId,
            name: t.name,
            sportKey: sportKey(t.sportKey),
            branchScopeId: t.scopeId,
            ageGroup: t.ageGroup,
            level: teamLevel(t.level),
            capacity: t.capacity,
            seasonId: fromSeasonId,
          })),
          {
            id: fromSeasonId,
            startsOn: fromSeason.startsOn,
          },
          {
            id: toSeasonId,
            startsOn: toSeason.startsOn,
            name: toSeason.name,
          },
          existingInTarget.map((t) => ({
            name: t.name,
            sportKey: sportKey(t.sportKey),
            branchScopeId: t.scopeId,
          })),
        );

        return {
          items: items.map((i) => ({
            sourceTeamId: i.sourceTeamId,
            sourceName: i.sourceName,
            action: i.action,
            reason: i.reason,
            name: i.name,
            ageGroup: i.ageGroup,
            sportKey: i.sportKey,
            branchScopeId: i.branchScopeId,
            level: i.level,
            capacity: i.capacity,
          })),
        };
      });
    }),
);
