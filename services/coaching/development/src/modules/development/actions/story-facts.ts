import { tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../lib/authz";
import { guard, coded } from "../../../../../../lib/errors";
import { DevAthleteRow, DevEnrollmentRow, DevTeamRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * Auto stories (plan ai-full-scope §17): the facts a coach-started story needs about one team —
 * its name, scope path and sport (the card, the audience, the sport's own words) and the first names
 * of the athletes the coach tagged, only those actively enrolled on that team (or, with
 * `allEnrolled`, of everyone enrolled: a story caption is checked against the whole squad's photo
 * consent). No surname, no date of birth, nothing else. Tenant from AuthData; the assistant decides who may ask.
 */

export interface StoryTeamFactsWire {
  team: { id: string; name: string; scopePath: string; sportKey: string };
  athletes: { athleteId: string; firstName: string }[];
}

export const storyTeamFacts = api(
  { expose: false, auth: true, method: "POST", path: "/internal/development/story-team-facts" },
  async (req: {
    teamId: string;
    athleteIds: string[];
    /** Every athlete actively enrolled on the team instead (a caption's names check). */
    allEnrolled?: boolean;
  }): Promise<StoryTeamFactsWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!tryFromPublicId("team", req.teamId))
        throw coded.notFound("development_team_not_found", "team not found");
      const ids = [...new Set(req.athleteIds)].filter((id) => tryFromPublicId("athlete", id));
      if (ids.length > 60)
        throw coded.invalidArgument(
          "development_60_athletes_per_story_at_most",
          "60 athletes per story at most",
        );
      return withTenant(await getOrm(), a, async (em) => {
        const t = await em.findOne(
          DevTeamRow,
          { id: req.teamId as never },
          { filters: { scope: false } },
        );
        if (!t) throw coded.notFound("development_team_not_found", "team not found");
        const on = req.allEnrolled
          ? await em.find(
              DevEnrollmentRow,
              { teamId: t.id as never, endedOn: null },
              { filters: { scope: false }, limit: 500 },
            )
          : ids.length
            ? await em.find(
                DevEnrollmentRow,
                { teamId: t.id as never, athleteId: { $in: ids as never[] }, endedOn: null },
                { filters: { scope: false } },
              )
            : [];
        const enrolled = new Set(on.map((e) => e.athleteId as string));
        const rows = enrolled.size
          ? await em.find(
              DevAthleteRow,
              { id: { $in: [...enrolled] as never[] } },
              { filters: { scope: false } },
            )
          : [];
        return {
          team: {
            id: t.id as string,
            name: t.name,
            scopePath: String(t.scopePath),
            sportKey: t.sportKey,
          },
          athletes: rows.map((r) => ({ athleteId: r.id as string, firstName: r.firstName })),
        };
      });
    }),
);
