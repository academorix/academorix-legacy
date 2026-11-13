import { competition, config, safety } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, idem } from "../../lib/testing";
import { draftFor, world, type World } from "../../academy/competition/test-world";

/*
 * Test world for video-analysis' `encore test` suites (never called by service code): the
 * competition world (U10 Boys, jerseys 1–5 for P0–P4, a coach, another team's coach, P0's
 * guardian), a league with our U10 at home, and the same athletes in safety with guardians — P3
 * and P4 consented to video analysis by their guardians, P2 an adult athlete who consented for
 * themself, P0 without consent. The fake result's home tracks wear 1, 4, 6, 8, 10 and 14.
 */

export interface VideoWorld extends World {
  fixtureId: string;
  /** A second home fixture of the same team (runner refusal, deletion). */
  fixture2Id: string;
  /** Every fixture of our team, home and away (one match each; tests that need several at once). */
  fixtureIds: string[];
  g3: AuthData;
  g4: AuthData;
  adult: AuthData;
  operator: AuthData;
  p: string[];
}

export const operatorAuth = (): AuthData => ({
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
});

export async function setTenantFlag(
  tenantId: string,
  key: string,
  value: boolean | null,
): Promise<void> {
  await config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "test" },
    { authData: operatorAuth() },
  );
}

const dob = (age: number) => `${new Date().getUTCFullYear() - age}-01-15`;

export async function videoWorld(label: string): Promise<VideoWorld> {
  const w = await world(label);
  const o = { authData: w.owner };
  const p = w.u10.athletes;
  // The competition world builds its teams with their scope path; its `World` type leaves it out.
  const u10 = w.u10 as World["u10"] & { path: string };
  const g3 = authAs({ tenantID: w.tenantId, grants: [grant("guardian", u10.path)], name: "G3" });
  const g4 = authAs({ tenantID: w.tenantId, grants: [grant("guardian", u10.path)], name: "G4" });
  const adult = authAs({
    tenantID: w.tenantId,
    grants: [grant("athlete", u10.path)],
    name: "P2",
  });
  const team = [{ teamId: w.u10.id, teamName: "U10 Boys", teamPath: u10.path }];
  for (const [i, id] of p.entries())
    await safety.syncAthlete(
      {
        athleteId: id,
        scopePath: u10.path,
        firstName: `P${i}`,
        lastName: "U10Boys",
        dateOfBirth: i === 2 ? dob(20) : dob(9),
        athleteUserId: i === 2 ? adult.userID : null,
        guardians:
          i === 0
            ? [{ userId: w.guardian.userID, name: "Sara Parent", isPrimary: true }]
            : i === 3
              ? [{ userId: g3.userID, name: "G3 Parent", isPrimary: true }]
              : i === 4
                ? [{ userId: g4.userID, name: "G4 Parent", isPrimary: true }]
                : [],
        teams: team,
      },
      o,
    );
  const consent = (who: AuthData, athleteId: string, kind: string) =>
    safety.setConsent(
      { idempotencyKey: idem(), athleteId, kind, granted: true },
      { authData: who },
    );
  for (const kind of ["video", "video_analysis"]) {
    await consent(g3, p[3]!, kind);
    await consent(g4, p[4]!, kind);
  }
  await consent(adult, p[2]!, "video_analysis");

  const d = await competition.createCompetition(draftFor(w), o);
  const fx = (await competition.fixtures({ competitionId: d.competition.id, oursOnly: true }, o))
    .fixtures;
  const home = fx.filter((f) => f.ourSide === "home");
  if (home.length < 2) throw new Error("test world: expected two home fixtures");
  return {
    ...w,
    fixtureId: home[0]!.id,
    fixture2Id: home[1]!.id,
    fixtureIds: fx.map((f) => f.id),
    g3,
    g4,
    adult,
    operator: operatorAuth(),
    p,
  };
}
