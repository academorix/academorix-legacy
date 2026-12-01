import { seasonAwardKind, type SeasonReelAward } from "@academorix/domain";
import { tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { AwardRow, AwardTemplateRow, DevTeamRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * L-C1 (ACA-1452): one child's awards over a season and the names of the teams they trained with,
 * for video-analysis' season in review reel. Internal (expose: false, no auth): the calling service
 * names the academy and calls only after it checked that the caller is the child's guardian (or
 * the adult athlete) and that a guardian agreed to the reel. Live awards only (never a revoked
 * one, a reason or who gave it); a medal is one a person gave, a badge an automatic grant or a
 * milestone (`seasonAwardKind`). Team names only for the team ids asked for. At most 400 days.
 */

const MAX_WINDOW_MS = 400 * 86_400_000;
const MAX_TEAMS = 50;

export const athleteSeasonRecords = api(
  { expose: false, method: "POST", path: "/internal/development/athlete-season" },
  async (req: {
    tenantId: string;
    athleteId: string;
    from: string;
    to: string;
    teamIds: string[];
  }): Promise<{ awards: SeasonReelAward[]; teams: { id: string; name: string }[] }> =>
    guard(async () => {
      const from = new Date(req.from);
      const to = new Date(req.to);
      if (
        Number.isNaN(from.getTime()) ||
        Number.isNaN(to.getTime()) ||
        !(from < to) ||
        to.getTime() - from.getTime() > MAX_WINDOW_MS ||
        req.teamIds.length > MAX_TEAMS
      )
        throw coded.invalidArgument(
          "development_season_window_invalid",
          "from and to are a window, with at most 50 teams",
        );
      if (!tryFromPublicId("athlete", req.athleteId)) return { awards: [], teams: [] };
      const teamIds = req.teamIds.filter((id) => tryFromPublicId("team", id));
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const rows = await em.find(
          AwardRow,
          { athleteId: req.athleteId, revokedAt: null, issuedAt: { $gte: from, $lt: to } },
          { orderBy: { issuedAt: "desc" }, limit: 200 },
        );
        const templates = rows.length
          ? await em.find(AwardTemplateRow, {
              id: { $in: [...new Set(rows.map((r) => String(r.templateId)))] },
            })
          : [];
        const awards: SeasonReelAward[] = [];
        for (const r of rows) {
          const t = templates.find((x) => x.id === r.templateId);
          if (!t) continue;
          awards.push({
            awardId: String(r.id),
            name: t.name,
            level: r.level ?? null,
            issuedAt: r.issuedAt.toISOString(),
            kind: seasonAwardKind(t.kind, r.issuedBy === null || r.issuedBy === undefined),
          });
        }
        const teams = teamIds.length
          ? (
              await em.find(DevTeamRow, { id: { $in: teamIds } }, { filters: { scope: false } })
            ).map((t) => ({ id: String(t.id), name: t.name }))
          : [];
        return { awards, teams };
      });
    }),
);
