import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { player_development as development, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import {
  applyEnrollment,
  applyGuardian,
  type DevEnrollmentSync,
} from "../modules/development/actions/internal.action";
import { getOrm } from "../database/orm";

/*
 * Test world for development's `encore test` suites (never called by service code): an
 * academy with a branch, a U10 football team, a U12 girls team and a swim squad, athletes on
 * them, guardians, and the callers the fixture tests sign in as. The read models are loaded
 * through development's internal sync endpoints, and enrollments / guardians through the same
 * `apply*` functions people's events reach (`subscriptions.ts`).
 */

/** Seed one enrollment into development's read model (what `enrollment-changed` does). */
export const seedEnrollment = async (req: { tenantId: string; enrollment: DevEnrollmentSync }) =>
  withTenant(await getOrm(), { tenantID: req.tenantId }, (em) =>
    applyEnrollment(em, req.tenantId, req.enrollment),
  );

/** Seed one guardian link into development's read model (what `guardian-linked` does). */
export const seedGuardian = async (req: {
  tenantId: string;
  userId: string;
  athleteId: string;
  linked: boolean;
}) =>
  withTenant(await getOrm(), { tenantID: req.tenantId }, (em) =>
    applyGuardian(em, req.tenantId, req.userId, req.athleteId, req.linked),
  );

export interface DevTeamT {
  id: string;
  path: string;
}

export interface DevWorld {
  tenantId: string;
  rootPath: string;
  branchPath: string;
  u10: DevTeamT & { athletes: string[]; enrollments: string[] };
  u12: DevTeamT & { athletes: string[]; enrollments: string[] };
  swim: DevTeamT & { athletes: string[]; enrollments: string[] };
  owner: AuthData;
  branchManager: AuthData;
  headCoach: AuthData;
  coach: AuthData;
  otherCoach: AuthData;
  finance: AuthData;
  guardian: AuthData;
  otherGuardian: AuthData;
  athleteSelf: AuthData;
}

export async function devWorld(label = "dev"): Promise<DevWorld> {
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
  const owner = authAs({
    tenantID: t.tenantId,
    grants: [grant("owner", t.rootPath)],
    name: "Reem Owner",
  });
  const node = (type: string, parentId: string, name: string) =>
    tenancy.saveScopeNode({ idempotencyKey: idem(), type, parentId, name }, { authData: owner });
  const branch = await node("branch", t.rootScopeId, "Downtown");
  const seasonId = newPublicId("season");

  const team = async (
    name: string,
    sportKey: string,
    ageGroup: string,
    n: number,
    dob: string,
    gender: string,
  ) => {
    const s = await node("team", branch.id, name);
    const id: string = toPublicId("team", fromPublicId("scope", s.id));
    await development.syncTeam({
      tenantId: t.tenantId,
      team: {
        id,
        scopePath: s.path,
        name,
        sportKey,
        ageGroup,
        level: "development",
        seasonId,
        seasonName: "2026/27",
        seasonStartsOn: "2026-09-01",
        status: "active",
      },
    });
    const athletes: string[] = [];
    const enrollments: string[] = [];
    for (let i = 0; i < n; i++) {
      const athleteId = newPublicId("athlete");
      const enrollmentId = newPublicId("enrollment");
      await development.syncAthlete({
        tenantId: t.tenantId,
        athlete: {
          id: athleteId,
          firstName: i === 0 ? `Layla${name.slice(0, 3)}` : `Kid${i}`,
          lastName: `Family${i}`,
          dateOfBirth: dob,
          gender,
          photoConsent: i !== 0,
        },
      });
      await seedEnrollment({
        tenantId: t.tenantId,
        enrollment: {
          id: enrollmentId,
          athleteId,
          teamId: id,
          sportKey,
          seasonId,
          startedOn: "2025-09-01",
          endedOn: null,
        },
      });
      athletes.push(athleteId);
      enrollments.push(enrollmentId);
    }
    return { id, path: s.path, athletes, enrollments };
  };

  const u10 = await team("U10 Boys", "football", "U10", 4, "2017-03-01", "male");
  const u12 = await team("U12 Girls", "football", "U12", 3, "2015-05-01", "female");
  const swim = await team("Swim Squad", "swimming", "U12", 2, "2015-06-01", "female");
  await development.syncAcademy({ tenantId: t.tenantId, name: `${label} academy` });

  const as = (role: string, path: string, name: string) =>
    authAs({ tenantID: t.tenantId, grants: [grant(role, path)], name });
  const guardian = as("guardian", t.rootPath, "Sara Parent");
  const otherGuardian = as("guardian", t.rootPath, "Khalid Parent");
  const athleteSelf = as("athlete", t.rootPath, "Kid Self");
  await seedGuardian({
    tenantId: t.tenantId,
    userId: guardian.userID,
    athleteId: u10.athletes[0]!,
    linked: true,
  });
  await seedGuardian({
    tenantId: t.tenantId,
    userId: otherGuardian.userID,
    athleteId: u10.athletes[1]!,
    linked: true,
  });
  await development.syncAthlete({
    tenantId: t.tenantId,
    athlete: {
      id: u12.athletes[1]!,
      firstName: "Kid1",
      lastName: "Family1",
      // 15 today: an own login reaches nothing under 13 (G-1).
      dateOfBirth: `${new Date().getUTCFullYear() - 15}-05-01`,
      selfUserId: athleteSelf.userID,
    },
  });

  return {
    tenantId: t.tenantId,
    rootPath: t.rootPath,
    branchPath: branch.path,
    u10,
    u12,
    swim,
    owner,
    branchManager: as("branch_manager", branch.path, "Bader Manager"),
    headCoach: as("head_coach", u10.path, "Omar Head"),
    coach: as("coach", u10.path, "Lina Coach"),
    otherCoach: as("coach", u12.path, "Nour Coach"),
    finance: as("finance", t.rootPath, "Fatima Finance"),
    guardian,
    otherGuardian,
    athleteSelf,
  };
}

export const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

export const daysAgo = (n: number) =>
  new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
