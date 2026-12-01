import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { competitions as competition, player_development as development, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { seedEnrollment } from "../../../player-development/src/__tests__/test-world";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import {
  applyAthlete,
  applyGuardian,
  applySquad,
} from "../modules/competition/actions/internal.action";
import type { Em } from "../modules/competition/functions/model.function";
import { getOrm } from "../database/orm";

/*
 * Test world for competition's `encore test` suites (never called by service code): an
 * academy with two football teams and a swim squad, synced into competition's and
 * development's read models through their internal endpoints and `apply*` functions (what
 * people's events do).
 */

const inTenant = async (tenantId: string, fn: (em: Em) => Promise<void>) =>
  withTenant(await getOrm(), { tenantID: tenantId }, fn);

export const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

export interface World {
  tenantId: string;
  owner: AuthData;
  coach: AuthData;
  otherCoach: AuthData;
  guardian: AuthData;
  /** `path`: the team's scope path, for grants held on one team only. */
  u10: { id: string; path: string; athletes: string[] };
  u12: { id: string; path: string; athletes: string[] };
  swim: { id: string; path: string; athletes: string[] };
}

export async function world(label: string): Promise<World> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug: testSlug(label),
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  const branch = await tenancy.saveScopeNode(
    { idempotencyKey: idem(), type: "branch", parentId: t.rootScopeId, name: "Downtown" },
    { authData: owner },
  );
  const team = async (name: string, sportKey: string, n: number) => {
    const node = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "team", parentId: branch.id, name },
      { authData: owner },
    );
    const id: string = toPublicId("team", fromPublicId("scope", node.id));
    const base = {
      id,
      scopePath: node.path,
      name,
      sportKey,
      ageGroup: "U12",
      level: "development",
      status: "active",
    };
    await competition.syncTeam({ tenantId: t.tenantId, team: { ...base, seasonId: "sea_x" } });
    await development.syncTeam({
      tenantId: t.tenantId,
      team: { ...base, seasonId: null, seasonName: null, seasonStartsOn: null },
    });
    const athletes: string[] = [];
    for (let i = 0; i < n; i++) {
      const athleteId = newPublicId("athlete");
      const enrollmentId = newPublicId("enrollment");
      const a = { id: athleteId, firstName: `P${i}`, lastName: name.replace(/\s/g, "") };
      await inTenant(t.tenantId, async (em) => {
        await applyAthlete(em, t.tenantId, a);
        await applySquad(em, t.tenantId, {
          enrollmentId,
          athleteId,
          teamId: id,
          jersey: i + 1,
          active: true,
        });
      });
      await development.syncAthlete({
        tenantId: t.tenantId,
        athlete: { ...a, dateOfBirth: "2015-01-01", gender: "female", photoConsent: true },
      });
      await seedEnrollment({
        tenantId: t.tenantId,
        enrollment: {
          id: enrollmentId,
          athleteId,
          teamId: id,
          sportKey,
          seasonId: null,
          startedOn: "2025-09-01",
          endedOn: null,
        },
      });
      athletes.push(athleteId);
    }
    return { id, path: node.path, athletes };
  };
  const u10 = await team("U10 Boys", "football", 5);
  const u12 = await team("U12 Girls", "football", 3);
  const swim = await team("Swim Squad", "swimming", 2);
  const guardian = authAs({ tenantID: t.tenantId, grants: [grant("guardian", t.rootPath)] });
  await inTenant(t.tenantId, (em) =>
    applyGuardian(em, t.tenantId, guardian.userID, u10.athletes[0]!, true),
  );
  return {
    tenantId: t.tenantId,
    owner,
    coach: authAs({ tenantID: t.tenantId, grants: [grant("coach", u10.path)] }),
    otherCoach: authAs({ tenantID: t.tenantId, grants: [grant("coach", u12.path)] }),
    guardian,
    u10,
    u12,
    swim,
  };
}

export const past = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

export const draftFor = (w: World, over: Record<string, unknown> = {}) => ({
  idempotencyKey: idem(),
  name: "Junior League",
  format: "league",
  sportKey: "football",
  ageGroup: "U10",
  organiser: "Dubai Junior League",
  startsOn: past(30).slice(0, 10),
  endsOn: null,
  doubleRoundRobin: true,
  entries: [
    { name: "U10 Boys", teamId: w.u10.id },
    { name: "Al Wasl Juniors", teamId: null },
    { name: "Marina Sharks", teamId: null },
    { name: "Sharjah Eagles", teamId: null },
  ],
  firstFixtureAt: past(30),
  intervalDays: 7,
  durationMin: 90,
  venue: "Sports Park",
  ...over,
});
