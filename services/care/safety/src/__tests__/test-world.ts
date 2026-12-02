import { newPublicId } from "@academorix/db";
import { FAMILY_CONSENT_VERSION } from "@academorix/domain";
import { expect, vi } from "vitest";
import { safety } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../academorix/scheduling/src/__tests__/test-world";
import { writeDslGrantRow } from "../../../../platform/iam/src/modules/grants/actions/grant-changed-testing";
import { seedDslRota } from "./dsl-rota-seed";
import { clearStaff } from "./testing";

/*
 * Test world for the care services (safety, medical, messaging, documents): scheduling's ops
 * world (an academy, a branch, U10 + U12 with rosters, coaches, a guardian, a desk) with the
 * athletes, guardians, staff and DSL rota synced into safety's read model. Tests only.
 */

export interface CareWorld extends OpsWorld {
  dsl: AuthData;
  medic: AuthData;
  admin: AuthData;
  /** An athlete login (Adam's older teammate, 16) — self-service autonomy. */
  teen: AuthData;
  teenAthleteId: string;
  staffUserIds: { head: string; assistant: string };
}

export async function careWorld(label = "care"): Promise<CareWorld> {
  const w = await opsWorld(label);
  const dsl = authAs({
    tenantID: w.tenantId,
    grants: [grant("dsl", w.rootPath)],
    name: "Dana DSL",
  });
  const medic = authAs({
    tenantID: w.tenantId,
    grants: [grant("medical", w.rootPath)],
    name: "Noor Medic",
  });
  const admin = authAs({
    tenantID: w.tenantId,
    grants: [grant("admin", w.rootPath)],
    name: "Adil Admin",
  });
  const teen = authAs({
    tenantID: w.tenantId,
    grants: [grant("athlete", w.rootPath)],
    name: "Kid5 Family5",
  });
  const o = { authData: w.owner };
  const dob = (age: number) => `${new Date().getUTCFullYear() - age}-01-15`;
  for (const [i, id] of w.u10.athletes.entries())
    await safety.syncAthlete(
      {
        athleteId: id,
        scopePath: w.u10.path,
        firstName: i === 0 ? "Adam" : `Kid${i}`,
        lastName: i === 0 ? "Haddad" : `Family${i}`,
        dateOfBirth: i === 5 ? dob(16) : dob(9),
        athleteUserId: i === 5 ? teen.userID : null,
        guardians:
          i === 0
            ? [{ userId: w.guardian.userID, name: "Sara Parent", isPrimary: true }]
            : i === 1
              ? [{ userId: w.otherGuardian.userID, name: "Khalid Parent", isPrimary: true }]
              : i === 5
                ? [{ userId: newPublicId("user"), name: "Teen Parent", isPrimary: true }]
                : [],
        teams: [{ teamId: w.u10.id, teamName: "U10 Boys", teamPath: w.u10.path }],
      },
      o,
    );
  for (const [i, id] of w.u12.athletes.entries())
    await safety.syncAthlete(
      {
        athleteId: id,
        scopePath: w.u12.path,
        firstName: `Girl${i}`,
        lastName: `Family${i}`,
        dateOfBirth: dob(11),
        guardians: [],
        teams: [{ teamId: w.u12.id, teamName: "U12 Girls", teamPath: w.u12.path }],
      },
      o,
    );
  await safety.syncStaff(
    {
      staffId: w.staff.head,
      userId: w.headCoach.userID,
      name: "Omar Head",
      title: "head_coach",
      teamIds: [w.u10.id],
    },
    o,
  );
  await safety.syncStaff(
    {
      staffId: w.staff.assistant,
      userId: w.coach.userID,
      name: "Lina Assist",
      title: "coach",
      teamIds: [w.u10.id],
    },
    o,
  );
  await safety.syncPerson(
    { userId: w.owner.userID, name: "Olivia Owner", kind: "staff", office: true },
    o,
  );
  await safety.syncPerson(
    { userId: w.frontDesk.userID, name: "Dana Desk", kind: "staff", office: true },
    o,
  );
  await safety.syncPerson({ userId: medic.userID, name: "Noor Medic", kind: "staff" }, o);
  await safety.syncPerson({ userId: teen.userID, name: "Kid5 Family5", kind: "athlete" }, o);
  // ACA-3088: case routing reads each rota member's grants from iam, so the DSL holds a real
  // academy-root `dsl` grant there (written straight to iam's table, no event), as in production.
  await writeDslGrantRow(w.tenantId, dsl.userID, { root: { id: w.rootScopeId, path: w.rootPath } });
  // ACA-3090: no endpoint writes the rota; the test-only seed puts the DSL on it at once (the
  // grant above has no event, so nothing else would before the 15-minute check).
  await seedDslRota(w.tenantId, [{ userId: dsl.userID, name: "Dana DSL" }]);
  return {
    ...w,
    dsl,
    medic,
    admin,
    teen,
    teenAthleteId: w.u10.athletes[5]!,
    staffUserIds: { head: w.headCoach.userID, assistant: w.coach.userID },
  };
}

/**
 * The first-use family consent (owner decision of 27 Nov 2026), given by a guardian for all their
 * children under 18 here, as a family that uses the app does. Without it video analysis,
 * Academorix AI and wearables never process the child's data. Call it after the children are
 * synced (it covers the children the guardian has at that moment); a repeat records nothing.
 */
export const giveFamilyConsent = (guardian: AuthData) =>
  safety.giveFamilyConsent(
    { idempotencyKey: idem(), version: FAMILY_CONSENT_VERSION, channel: "mobile" },
    { authData: guardian },
  );

/** One guardian of a U10 athlete as safety keeps them: their login and the name safety shows. */
export interface SafetyGuardian {
  /** The guardian's synthetic login (its `userID` is what safety links). */
  who: AuthData;
  /** The name safety shows for them. */
  name: string;
}

/**
 * The ops world's U10 athletes in safety's read model, with their guardians, for tests built on the
 * ops world rather than `careWorld` (the cameras: their consent gate and `setConsent` read safety).
 * The ops world links families in scheduling and people only, so without this safety knows no
 * guardian and `setConsent` answers "athlete not found". Every athlete is 9 and on U10. Call it
 * before `giveFamilyConsent`, which covers the children a guardian has at that moment.
 *
 * @param w - the ops world whose U10 is synced.
 * @param guardians - the guardians by roster index; the world's own links by default (Sara Parent
 *   for athlete 0, Khalid Parent for athlete 1), everyone else none.
 */
export async function syncU10IntoSafety(
  w: OpsWorld,
  guardians: Readonly<Record<number, readonly SafetyGuardian[]>> = {
    0: [{ who: w.guardian, name: "Sara Parent" }],
    1: [{ who: w.otherGuardian, name: "Khalid Parent" }],
  },
): Promise<void> {
  const dateOfBirth = `${new Date().getUTCFullYear() - 9}-01-15`;
  for (const [i, id] of w.u10.athletes.entries())
    await safety.syncAthlete(
      {
        athleteId: id,
        scopePath: w.u10.path,
        firstName: i === 0 ? "Adam" : `Kid${i}`,
        lastName: i === 0 ? "Haddad" : `Family${i}`,
        dateOfBirth,
        guardians: (guardians[i] ?? []).map((g, k) => ({
          userId: g.who.userID,
          name: g.name,
          isPrimary: k === 0,
        })),
        teams: [{ teamId: w.u10.id, teamName: "U10 Boys", teamPath: w.u10.path }],
      },
      { authData: w.owner },
    );
}

/** A far-off expiry for credentials that must be valid in a test. */
export const inYears = (n: number) => `${new Date().getUTCFullYear() + n}-06-30`;

export const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

/**
 * A coach of U10 of their own: a staff record in safety (linked to their login), vetted, and a
 * `coach` grant on U10. Each on-duty test takes its own, so no coach is ever booked twice at
 * overlapping times in a setup (ACA-2202). Assign `staffId` to a session with `coachStaffIds`.
 */
export async function dutyCoach(
  w: CareWorld,
  name = "Duty Coach",
  /** The team they coach (their grant and staff record): U10 unless another is given. */
  team: { id: string; path: string } = w.u10,
): Promise<{ auth: AuthData; staffId: string }> {
  const staffId = newPublicId("staff");
  const auth = authAs({ tenantID: w.tenantId, grants: [grant("coach", team.path)], name });
  const o = { authData: w.owner };
  await safety.syncStaff(
    { staffId, userId: auth.userID, name, title: "coach", teamIds: [team.id] },
    o,
  );
  await clearStaff([staffId], o);
  return { auth, staffId };
}

/**
 * An emergency alert's hand-off runs in a job after the request answers (ACA-2190): wait until every
 * recipient was handed off and answer the alert as it then stands. Tests only.
 */
export async function settled(w: CareWorld, id: string, timeoutMs = 120_000) {
  await vi.waitFor(
    async () =>
      expect(
        (await safety.emergencyBroadcast({ id }, { authData: w.owner })).handoffCompletedAt,
      ).not.toBeNull(),
    { timeout: timeoutMs, interval: 250 },
  );
  return safety.emergencyBroadcast({ id }, { authData: w.owner });
}
