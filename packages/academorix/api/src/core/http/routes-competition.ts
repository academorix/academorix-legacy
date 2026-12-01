/**
 * Competition lane (BE-3): competitions, fixtures, results, reschedule — services/academorix/coaching/competitions —
 * plus the two load reports, which are wearables' data (`/wearables/.../load`) joined with the
 * team / event names the contract needs. Spread into `HTTP_ROUTES` (routes.ts).
 *
 * The wire cast is made honest by `routes-competition.fit.ts` (typecheck) and the contract
 * scenarios (`contract-scenarios-competition.ts`).
 */
import type { EventLoad, TeamLoadReport } from "../coaching/wearables";
import type { HttpRoutes } from "./routes";

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const COMPETITION_ROUTES: HttpRoutes = {
  competitions: {
    service: "competition",
    endpoint: "GET /competition/competitions",
    impl: (c) => async (q) => wire((await c.enc.competition.competitions({ ...q })).competitions),
  },
  competition: {
    service: "competition",
    endpoint: "GET /competition/competitions/:id",
    impl: (c) => (id) => wire(c.enc.competition.competition(id)),
  },
  createCompetition: {
    service: "competition",
    endpoint: "POST /competition/competitions",
    impl: (c) => (i) =>
      wire(
        c.enc.competition.createCompetition({
          idempotencyKey: i.idempotencyKey,
          name: i.name,
          format: i.format,
          sportKey: i.sportKey,
          ageGroup: i.ageGroup,
          organiser: i.organiser,
          startsOn: i.startsOn,
          endsOn: i.endsOn,
          doubleRoundRobin: i.doubleRoundRobin,
          entries: i.entries.map((e) => ({ name: e.name, teamId: e.teamId })),
          ...(i.galaEvents ? { galaEvents: [...i.galaEvents] } : {}),
          ...(i.groups !== undefined ? { groups: i.groups } : {}),
          firstFixtureAt: i.firstFixtureAt,
          intervalDays: i.intervalDays,
          durationMin: i.durationMin,
          venue: i.venue,
        }),
      ),
  },
  fixtures: {
    service: "competition",
    endpoint: "GET /competition/fixtures",
    impl: (c) => async (q) => wire((await c.enc.competition.fixtures({ ...q })).fixtures),
  },
  fixture: {
    service: "competition",
    endpoint: "GET /competition/fixtures/:id",
    impl: (c) => (id) => wire(c.enc.competition.fixture(id)),
  },
  rescheduleFixture: {
    service: "competition",
    endpoint: "PUT /competition/fixtures/:fixtureId/schedule",
    impl: (c) => (i) =>
      wire(
        c.enc.competition.rescheduleFixture(i.fixtureId, {
          idempotencyKey: i.idempotencyKey,
          startsAt: i.startsAt,
          ...(i.venue !== undefined ? { venue: i.venue } : {}),
        }),
      ),
  },
  cancelFixture: {
    service: "competition",
    endpoint: "PUT /competition/fixtures/:fixtureId/cancel",
    impl: (c) => (i) =>
      wire(c.enc.competition.cancelFixture(i.fixtureId, { idempotencyKey: i.idempotencyKey })),
  },
  archiveCompetition: {
    service: "competition",
    endpoint: "PUT /competition/competitions/:id/archive",
    impl: (c) => (i) =>
      wire(c.enc.competition.archiveCompetition(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  addCompetitionEntry: {
    service: "competition",
    endpoint: "POST /competition/competitions/:id/entries",
    impl: (c) => (i) =>
      wire(
        c.enc.competition.addCompetitionEntry(i.id, {
          idempotencyKey: i.idempotencyKey,
          name: i.name,
          teamId: i.teamId,
        }),
      ),
  },
  withdrawCompetitionEntry: {
    service: "competition",
    endpoint: "PUT /competition/competitions/:id/entries/:entryId/withdraw",
    impl: (c) => (i) =>
      wire(
        c.enc.competition.withdrawCompetitionEntry(i.id, i.entryId, {
          idempotencyKey: i.idempotencyKey,
        }),
      ),
  },
  enterFixtureResult: {
    service: "competition",
    endpoint: "POST /competition/fixtures/:fixtureId/result",
    impl: (c) => (i) =>
      wire(
        c.enc.competition.enterFixtureResult(i.fixtureId, {
          idempotencyKey: i.idempotencyKey,
          version: i.version,
          ...(i.result !== undefined
            ? {
                result:
                  i.result === null
                    ? null
                    : i.result.kind === "score"
                      ? {
                          kind: "score",
                          home: i.result.home,
                          away: i.result.away,
                          decider: i.result.decider,
                        }
                      : {
                          kind: "sets",
                          sets: i.result.sets.map((x) => ({
                            home: x.home,
                            away: x.away,
                            ...(x.tiebreak !== undefined ? { tiebreak: x.tiebreak } : {}),
                          })),
                        },
              }
            : {}),
          ...(i.scorers ? { scorers: i.scorers.map((s) => ({ ...s })) } : {}),
          ...(i.swims ? { swims: i.swims.map((s) => ({ ...s })) } : {}),
        }),
      ),
  },

  // --- load reports (wearables' data, joined with names from tenancy / scheduling) ---------------
  teamLoad: {
    service: "wearables",
    endpoint: "GET /wearables/teams/:teamId/load + GET /tenancy/teams/:id",
    impl: (c) => async (q) => {
      const [load, team] = await Promise.all([
        c.enc.wearables.teamLoad(q.teamId, q.weeks !== undefined ? { weeks: q.weeks } : {}),
        c.enc.tenancy.teamDetail(q.teamId),
      ]);
      const rows = [...load.rows].sort(
        (a, b) => b.distanceM - a.distanceM || a.athleteName.localeCompare(b.athleteName),
      );
      return wire<TeamLoadReport>({ ...load, teamName: team.team.name, rows });
    },
  },
  eventLoad: {
    service: "wearables",
    endpoint: "GET /wearables/events/:eventId/load + GET /events/:id + team load (roster)",
    impl: (c) => async (eventId) => {
      const detail = await c.enc.scheduling.event(eventId);
      const e = detail.event;
      // The backend lists only athletes who have a session; the coach view shows the whole
      // roster (and who is connected), which the team's load report carries.
      const [load, roster] = await Promise.all([
        c.enc.wearables.eventLoad(eventId),
        c.enc.wearables.teamLoad(e.teamId, { weeks: 1 }),
      ]);
      const sessions = new Map(load.rows.map((r) => [r.athleteId, r.session]));
      const rows = roster.rows.map((r) => {
        const s = sessions.get(r.athleteId) ?? null;
        return {
          athleteId: r.athleteId,
          athleteName: r.athleteName,
          connection: r.connection,
          session: s ? { ...s, matchLabel: e.title } : null,
        };
      });
      for (const r of load.rows)
        if (!roster.rows.some((x) => x.athleteId === r.athleteId))
          rows.push({
            athleteId: r.athleteId,
            athleteName: r.athleteName,
            connection: null,
            session: r.session ? { ...r.session, matchLabel: e.title } : null,
          });
      return wire<EventLoad>({
        eventId: e.id,
        title: e.title,
        kind: e.kind,
        startsAt: e.startsAt,
        rows,
      });
    },
  },
  // --- ladders (row 2.34) -------------------------------------------------------------------
  ladders: {
    service: "competition",
    endpoint: "GET /competition/ladders",
    impl: (c) => async (q) => wire((await c.enc.competition.ladders({ ...q })).ladders),
  },
  ladder: {
    service: "competition",
    endpoint: "GET /competition/ladders/:id",
    impl: (c) => (id) => wire(c.enc.competition.ladder(id)),
  },
  createLadder: {
    service: "competition",
    endpoint: "POST /competition/ladders",
    impl: (c) => (i) =>
      wire(
        c.enc.competition.createLadder({
          idempotencyKey: i.idempotencyKey,
          name: i.name,
          sportKey: i.sportKey,
          ...(i.rules ? { rules: { ...i.rules } } : {}),
          athleteIds: [...i.athleteIds],
        }),
      ),
  },
  updateLadder: {
    service: "competition",
    endpoint: "PUT /competition/ladders/:id",
    impl: (c) => (i) =>
      wire(
        c.enc.competition.updateLadder(i.id, {
          idempotencyKey: i.idempotencyKey,
          version: i.version,
          ...(i.name !== undefined ? { name: i.name } : {}),
          ...(i.rules ? { rules: { ...i.rules } } : {}),
        }),
      ),
  },
  archiveLadder: {
    service: "competition",
    endpoint: "PUT /competition/ladders/:id/archive",
    impl: (c) => (i) =>
      wire(c.enc.competition.archiveLadder(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  addLadderPlayer: {
    service: "competition",
    endpoint: "POST /competition/ladders/:id/players",
    impl: (c) => (i) =>
      wire(
        c.enc.competition.addLadderPlayer(i.id, {
          idempotencyKey: i.idempotencyKey,
          athleteId: i.athleteId,
        }),
      ),
  },
  removeLadderPlayer: {
    service: "competition",
    endpoint: "PUT /competition/ladders/:id/players/:playerId/remove",
    impl: (c) => (i) =>
      wire(
        c.enc.competition.removeLadderPlayer(i.id, i.playerId, {
          idempotencyKey: i.idempotencyKey,
        }),
      ),
  },
  reorderLadder: {
    service: "competition",
    endpoint: "PUT /competition/ladders/:id/order",
    impl: (c) => (i) =>
      wire(
        c.enc.competition.reorderLadder(i.id, {
          idempotencyKey: i.idempotencyKey,
          version: i.version,
          playerIds: [...i.playerIds],
          reason: i.reason,
        }),
      ),
  },
  challengeLadderPlayer: {
    service: "competition",
    endpoint: "POST /competition/ladders/:id/challenges",
    impl: (c) => (i) =>
      wire(
        c.enc.competition.challengeLadderPlayer(i.id, {
          idempotencyKey: i.idempotencyKey,
          challengerId: i.challengerId,
          defenderId: i.defenderId,
        }),
      ),
  },
  enterLadderResult: {
    service: "competition",
    endpoint: "POST /competition/ladder-challenges/:challengeId/result",
    impl: (c) => (i) =>
      wire(
        c.enc.competition.enterLadderResult(i.challengeId, {
          idempotencyKey: i.idempotencyKey,
          version: i.version,
          // Domain FixtureResult has readonly arrays; the wire shape is the same fields.
          result: i.result as never,
        }),
      ),
  },
  forfeitLadderChallenge: {
    service: "competition",
    endpoint: "PUT /competition/ladder-challenges/:challengeId/forfeit",
    impl: (c) => (i) =>
      wire(
        c.enc.competition.forfeitLadderChallenge(i.challengeId, {
          idempotencyKey: i.idempotencyKey,
          version: i.version,
          by: i.by,
        }),
      ),
  },
  withdrawLadderChallenge: {
    service: "competition",
    endpoint: "PUT /competition/ladder-challenges/:challengeId/withdraw",
    impl: (c) => (i) =>
      wire(
        c.enc.competition.withdrawLadderChallenge(i.challengeId, {
          idempotencyKey: i.idempotencyKey,
          version: i.version,
        }),
      ),
  },
};
