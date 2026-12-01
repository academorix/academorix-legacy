import { attestationOf } from "@academorix/api";
import { withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { ai, competition, config, development, safety, scheduling } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import {
  draftFor,
  world,
  type World,
} from "../../../../competitions/competition/src/__tests__/test-world";
import { giveFamilyConsent } from "../../../../care/safety/src/__tests__/test-world";
import { seedGuardian } from "../../../../academorix/development/src/__tests__/test-world";
import { VideoJobRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";

/*
 * Test world for video-analysis' `encore test` suites (never called by service code): the
 * competition world (U10 Boys, jerseys 1–5 for P0–P4, a coach, another team's coach, P0's
 * guardian), a league with our U10 at home, and the same athletes in safety with guardians — P3
 * and P4 consented to video analysis by their guardians, P2 an adult athlete who consented for
 * themself, P0 without consent. The fake result's home tracks wear 1, 4, 6, 8, 10 and 14.
 * The world's teams are also in scheduling (`WORLD_TEAMS`), as team-changed puts them there in
 * production: every coach call reads the fixture team's node from scheduling (ACA-2649).
 */

/**
 * The competition world's teams, as `videoWorld` syncs them into scheduling. Video analysis'
 * `fixtureCoachedBy` asks `scheduling.teamsInfo` for the fixture team's scope path (ACA-2649); the
 * competition world builds its teams with tenancy scope nodes only, which publish no
 * team-changed, so without this every coach call answers not_found.
 */
export const WORLD_TEAMS: readonly {
  key: "u10" | "u12" | "swim";
  name: string;
  sportKey: string;
}[] = [
  { key: "u10", name: "U10 Boys", sportKey: "football" },
  { key: "u12", name: "U12 Girls", sportKey: "football" },
  { key: "swim", name: "Swim Squad", sportKey: "swimming" },
];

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

/**
 * What a global flag write adds so config accepts it (ACA-2587): switching an attestation flag on
 * (`video.privacy.assessmentSigned`) names the version of the statement in force, as the Ops console
 * does once the operator has confirmed it. Switching one off or back to its default, and every other
 * flag, add nothing. The config guard itself is never bypassed: a suite that switches the signed
 * assessment on goes through the same check an operator does.
 */
export function attestedFor(key: string, value: unknown): { attestedVersion?: string } {
  const attestation = attestationOf(key);
  return attestation && value === true ? { attestedVersion: attestation.version } : {};
}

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

/**
 * Mark a match's result as a real engine's (the local RF-DETR worker), as if it had run the job:
 * the only runner a suite can run is the demo engine, whose result is a sample and never leaves
 * video-analysis (`mayLeaveVideoAnalysis`). Suites that prove what a real result does use this.
 */
export async function asRealEngineResult(tenantId: string, matchId: string): Promise<void> {
  await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    for (const j of await em.find(VideoJobRow, { matchId: matchId as never })) j.runner = "rfdetr";
    await em.flush();
  });
}

const dob = (age: number) => `${new Date().getUTCFullYear() - age}-01-15`;

/** The academy's AI switch and monthly cap (GPU jobs are admitted against them). */
export async function setAi(w: World, enabled: boolean, monthlyCap: number | null): Promise<void> {
  await ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled,
      provider: "anthropic",
      monthlyCap,
    },
    { authData: w.owner },
  );
}

export async function videoWorld(label: string): Promise<VideoWorld> {
  const w = await world(label);
  const o = { authData: w.owner };
  // GPU jobs need the academy's AI on (ai.admitExternal); no cap.
  await setAi(w, true, null);
  // Scheduling knows the teams too (WORLD_TEAMS): fixtureCoachedBy reads the team's node there.
  for (const t of WORLD_TEAMS)
    await scheduling.syncTeam({ teamId: w[t.key].id, name: t.name, sportKey: t.sportKey }, o);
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
  // P3's and P4's families use the app: they gave the first-use family consent (27 Nov 2026).
  await giveFamilyConsent(g3);
  await giveFamilyConsent(g4);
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

/*
 * Skills challenges (AI scope wave 2): the video world plus development's read model of who is
 * whose — the guardians linked to their children and P2 as an adult with their own login. G3 and
 * G4 agreed to skills challenges for P3 and P4 (the video world gave them `video` already); P2,
 * the adult, has only the field-camera `video_analysis` consent until a test agrees for them. G3
 * also agreed to P3's first name on leaderboards; nobody else did.
 */
export type SkillsWorld = VideoWorld;

export async function skillsWorld(label: string): Promise<SkillsWorld> {
  const w = await videoWorld(label);
  const link = (who: AuthData, athleteId: string) =>
    seedGuardian({ tenantId: w.tenantId, userId: who.userID, athleteId, linked: true });
  await link(w.guardian, w.p[0]!);
  await link(w.g3, w.p[3]!);
  await link(w.g4, w.p[4]!);
  await development.syncAthlete({
    tenantId: w.tenantId,
    athlete: {
      id: w.p[2]!,
      firstName: "P2",
      lastName: "U10Boys",
      dateOfBirth: dob(20),
      selfUserId: w.adult.userID,
    },
  });
  for (const [who, athleteId] of [
    [w.g3, w.p[3]!],
    [w.g4, w.p[4]!],
  ] as const)
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId, kind: "skills_challenges", granted: true },
      { authData: who },
    );
  await safety.setConsent(
    { idempotencyKey: idem(), athleteId: w.p[3]!, kind: "leaderboard_name", granted: true },
    { authData: w.g3 },
  );
  return w;
}
