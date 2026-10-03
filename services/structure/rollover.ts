import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { planRollover, checkRollover, parseId } from "@academorix/domain";
import type { Id } from "@academorix/domain";
import { requirePermission, tenantCaller } from "../lib/authz";
import { guard } from "../lib/errors";
import { idempotent } from "../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { api, APIError } from "encore.dev/api";

import { getOrm } from "./orm";
import { SeasonRow, TeamProfileRow } from "./entities";
import { idempotencyStore } from "./cache";
import { seasonStatus } from "./season-status";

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
          em.findOneOrFail(SeasonRow, { id: fromPublicId("season", fromSeasonId) }),
          em.findOneOrFail(SeasonRow, { id: fromPublicId("season", toSeasonId) }),
        ]);

        const reason = checkRollover(
          {
            id: fromSeasonId,
            name: fromSeason.name,
            startsOn: fromSeason.startsOn.toISOString().split("T")[0],
            organizationScopeId: toPublicId("scope", fromSeason.organizationScopeId),
            status: seasonStatus(fromSeason.status),
          },
          {
            id: toSeasonId,
            name: toSeason.name,
            startsOn: toSeason.startsOn.toISOString().split("T")[0],
            organizationScopeId: toPublicId("scope", toSeason.organizationScopeId),
            status: seasonStatus(toSeason.status),
          },
        );

        if (reason) throw APIError.failedPrecondition(reason);

        const teams = await em.find(TeamProfileRow, {
          seasonId: fromPublicId("season", fromSeasonId),
        });

        const existingInTarget = await em.find(TeamProfileRow, {
          seasonId: fromPublicId("season", toSeasonId),
        });

        const items = planRollover(
          teams.map((t) => ({
            id: toPublicId("team", t.teamId),
            name: t.name,
            sportKey: t.sportKey,
            branchScopeId: t.scopeId as Id<"scope">,
            ageGroup: t.ageGroup,
            level: t.level,
            capacity: t.capacity,
            seasonId: req.fromSeasonId,
          })),
          {
            id: req.fromSeasonId,
            startsOn: fromSeason.startsOn.toISOString().split("T")[0],
          },
          {
            id: req.toSeasonId,
            startsOn: toSeason.startsOn.toISOString().split("T")[0],
            name: toSeason.name,
          },
          existingInTarget.map((t) => ({
            name: t.name,
            sportKey: t.sportKey,
            branchScopeId: t.scopeId as Id<"scope">,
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
