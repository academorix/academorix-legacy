import { tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { CompSquadRow, FixtureRow } from "../../../database/entities/entities";
import { bundleOf, isBye } from "../functions/model.function";
import { getOrm } from "../../../database/orm";

/*
 * A fixture as video analysis needs it when a session's recording is filed as its match video (Cameras 2,
 * ACA-2831): no person asks, so there is no coach to ask `fixture` as. video-analysis calls with a server-built caller
 * (the tenant from its own rows, never from a client) and the recorded session (scheduling's match event, which it
 * linked to the fixture), and gets the fixture of our team on that session: our side, the sport, the start, the venue
 * and the squad's ids with their shirt numbers, never a name. A session with no fixture of our team, a bye, or another
 * academy's session answers not_found.
 */

export interface VideoFixtureWire {
  fixtureId: string;
  teamId: string;
  /** The session the fixture's match is on the schedule as (scheduling links it). */
  eventId: string;
  sportKey: string;
  ourSide: "home" | "away";
  startsAt: string;
  venue: string;
  /** scheduled | completed | cancelled | postponed */
  status: string;
  /** Our active squad: ids and shirt numbers only. */
  roster: { athleteId: string; jersey: number | null }[];
}

const notFound = () => coded.notFound("competition_fixture_not_found", "fixture not found");

export const videoFixture = api(
  { expose: false, auth: true, method: "POST", path: "/internal/competition/video-fixture" },
  async (req: { eventId: string }): Promise<VideoFixtureWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!tryFromPublicId("event", req.eventId)) throw notFound();
      return withTenant(await getOrm(), a, async (em) => {
        const row = await em.findOne(
          FixtureRow,
          { eventId: req.eventId, teamId: { $ne: null } },
          { orderBy: { startsAt: "asc" } },
        );
        if (!row || !row.teamId) throw notFound();
        const teamId = row.teamId;
        const eventId = req.eventId;
        const b = await bundleOf(em, row.competitionId);
        const f = b.fixtures.find((x) => x.id === row.id);
        if (!f || isBye(b, f)) throw notFound();
        const home = b.entries.find((e) => e.id === f.homeEntryId);
        const squad = await em.find(
          CompSquadRow,
          { teamId, active: true },
          { orderBy: { jersey: "asc" } },
        );
        return {
          fixtureId: f.id,
          teamId,
          eventId,
          sportKey: b.c.sportKey,
          ourSide: home?.teamId === teamId ? "home" : "away",
          startsAt: f.startsAt.toISOString(),
          venue: f.venue,
          status: f.status,
          roster: squad.map((s) => ({ athleteId: s.athleteId, jersey: s.jersey ?? null })),
        };
      });
    }),
);
