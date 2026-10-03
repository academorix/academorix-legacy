import { appMeta } from "encore.dev";
import { api, APIError } from "encore.dev/api";
import log from "encore.dev/log";
import { competition, tenancy } from "~encore/clients";

import { seedAllowed } from "../lib/seed/policy";
import { authAs, grant } from "../lib/synthetic-auth";
import { knownTenants } from "./core";

/*
 * `POST /dev/seed-competition` — LOCAL ONLY (not_found anywhere but Encore's local cloud). After
 * `/dev/seed` (whose `tenants[].tenantId` it takes as `tenantIds`), give every seeded academy one football league (our first football team plus three
 * invented clubs, a double round robin that started 10 days ago) with the first of our fixtures
 * played, so the competition screens and the contract recordings have a competition, a table, a
 * fixture with a result and upcoming ones. Idempotent: fixed Idempotency-Keys, so a second run
 * replays. Every write goes through the real endpoints (permissions, events, audit). It lives
 * here, with the other dev seeds that orchestrate several services, because a service can't call
 * its own endpoints as another caller. No real person's data: club names are invented.
 */

const DAY = 86_400_000;
const key = (t: string, what: string) => `seed-comp-${t.slice(4, 30)}-${what}`;

async function seedTenant(tenantId: string): Promise<boolean> {
  const root = await tenancy.rootScope({ authData: authAs({ tenantID: tenantId }) });
  const owner = { authData: authAs({ tenantID: tenantId, grants: [grant("owner", root.path)] }) };
  const existing = await competition.competitions({}, owner);
  if (existing.competitions.length > 0) return false;
  const teams = (await tenancy.adminTeams(owner)).teams;
  const team = teams.find(
    (t) => t.team.sportKey === "football" && t.team.status === "active",
  )?.team;
  if (!team) {
    log.warn("seed-competition: no active football team", {
      teams: teams.map((t) => `${t.team.sportKey}/${t.team.status}`).join(","),
    });
    return false;
  }
  const start = new Date(Date.now() - 10 * DAY);
  start.setUTCHours(15, 0, 0, 0);
  const created = await competition.createCompetition(
    {
      idempotencyKey: key(tenantId, "league"),
      name: `${team.ageGroup} Development League`,
      format: "league",
      sportKey: "football",
      ageGroup: team.ageGroup,
      organiser: "Regional Youth Football Association",
      startsOn: start.toISOString().slice(0, 10),
      endsOn: null,
      doubleRoundRobin: true,
      entries: [
        { name: team.name, teamId: team.id },
        { name: "Harbour Juniors", teamId: null },
        { name: "Northgate Academy", teamId: null },
        { name: "Riverside FC", teamId: null },
      ],
      firstFixtureAt: start.toISOString(),
      intervalDays: 7,
      durationMin: 90,
      venue: "Main pitch",
    },
    owner,
  );
  const ours = (
    await competition.fixtures({ competitionId: created.competition.id, oursOnly: true }, owner)
  ).fixtures.find((f) => f.canEnterResult && f.status === "scheduled");
  if (ours)
    await competition
      .enterFixtureResult(
        {
          idempotencyKey: key(tenantId, "result-1"),
          fixtureId: ours.id,
          version: ours.version,
          result: { kind: "score", home: 2, away: 1, decider: null },
        },
        owner,
      )
      .catch((e) => log.warn("seed-competition: result skipped", { error: String(e) }));
  return true;
}

export const seedCompetition = api(
  { expose: true, auth: false, method: "POST", path: "/dev/seed-competition" },
  async (req: { tenantIds?: string[] }): Promise<{ seeded: number }> => {
    // Demo data: local / development only (services/lib/seed/policy.ts); a 404 elsewhere.
    if (!seedAllowed(appMeta().environment, "demo")) throw APIError.notFound("not found");
    let seeded = 0;
    // The ids `/dev/seed` returned (this service only learns a tenant once someone uses it).
    for (const t of req.tenantIds?.length ? req.tenantIds : await knownTenants()) {
      try {
        if (await seedTenant(t)) seeded++;
      } catch (e) {
        log.warn("seed-competition: academy skipped", {
          error: e instanceof Error ? e.message : String(e),
        });
      }
    }
    return { seeded };
  },
);
