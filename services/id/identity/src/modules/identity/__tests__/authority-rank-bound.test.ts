import { randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs, idem, testSlug } from "../../../../../../platform/service-kit/testing";
import { createAuthorityInvitation } from "../actions/authority-members.action";
import { db } from "../../../database/database";

/*
 * Rank-bounded granting of Oversight's authority-only keys (ACA-878, CTO ruling 29 Nov): an authority's
 * administrator manages its officials, but never raises their OWN role to one carrying a key they do
 * not hold already (oversight.answers.settings, oversight.answers.permit), neither by changing their
 * member row nor by accepting an invitation they sent to themselves. With one key per write, moving
 * between the head of licensing and the inspector gains the other's key, so it is a raise too. Raising
 * someone else stays the administrators' job.
 */

const password = randomBytes(18).toString("base64url");

async function refusal(p: Promise<unknown>): Promise<{ code: string; stable: string | undefined }> {
  let refused: unknown;
  try {
    await p;
  } catch (e) {
    refused = e;
  }
  if (typeof refused !== "object" || refused === null) throw new Error("expected a refusal");
  const code = "code" in refused && typeof refused.code === "string" ? refused.code : "none";
  return { code, stable: stableCodeIn("details" in refused ? refused.details : undefined) };
}

async function person(tag: string) {
  const email = `${testSlug(tag)}@example.gov`;
  const user = await identity.createUser({
    email,
    name: `${tag} Official`,
    password,
    givenName: tag,
    familyName: "Official",
    verified: true,
  });
  return { email, userId: user.userId };
}

describe("authority roles: rank-bounded self-change (ACA-878)", () => {
  let authorityId: string;
  let chair: Awaited<ReturnType<typeof person>>;
  let analyst: Awaited<ReturnType<typeof person>>;
  let head: Awaited<ReturnType<typeof person>>;
  let inspector: Awaited<ReturnType<typeof person>>;

  /** The AuthData the authHandler builds for an official of this authority (tests only). */
  const officialAuth = (userId: string, role: string, admin: boolean): AuthData => ({
    userID: userId,
    displayName: "Test Official",
    personID: null,
    method: "bearer",
    sessionID: null,
    tenantID: null,
    activeScopePath: null,
    grants: [],
    grantedPaths: [],
    permissions: [],
    grantsVersion: 0,
    principal: "authority",
    authority: {
      authorityID: authorityId,
      role,
      admin,
      allReach: true,
      officeIDs: [],
      areaIDs: [],
      sports: null,
    },
    realm: { kind: "authority", id: authorityId },
    secondFactorAt: null,
  });

  const roleOf = async (userId: string) =>
    (
      await db.queryRow<{ role: string }>`
        SELECT role FROM authority_members
        WHERE authority_id = ${fromPublicId("authority", authorityId)} AND user_id = ${userId}`
    )?.role;

  beforeAll(async () => {
    const op = await identity.createUser({
      email: `${testSlug("op")}@example.test`,
      name: "Operator",
      password: null,
      givenName: "Op",
      familyName: "Erator",
      verified: true,
    });
    authorityId = (
      await tenancy.createAuthority({
        operatorId: op.userId,
        slug: testSlug("rank"),
        shortName: "RANK",
        name: { en: "Rank Test Authority" },
      })
    ).id;
    chair = await person("chair");
    analyst = await person("analyst");
    const uuid = fromPublicId("authority", authorityId);
    const join = (userId: string, role: string, admin: boolean) => db.exec`
        INSERT INTO authority_members (authority_id, user_id, role, is_admin, all_reach, office_ids,
          area_ids, status, source, status_by)
        VALUES (${uuid}, ${userId}, ${role}, ${admin}, true, '{}'::text[], '{}'::text[], 'active',
          'invite', 'admin')`;
    await join(chair.userId, "chairman", true);
    await join(analyst.userId, "analyst", false);
    head = await person("head");
    inspector = await person("inspector");
    await join(head.userId, "head_of_licensing", true);
    await join(inspector.userId, "inspector", true);
  });

  it("an administrator cannot give themselves a role carrying an answer key", async () => {
    const auth = officialAuth(chair.userId, "chairman", true);
    for (const role of ["head_of_licensing", "inspector"]) {
      const r = await refusal(
        identity.changeAuthorityMember(
          { idempotencyKey: idem(), userId: chair.userId, role },
          { authData: auth },
        ),
      );
      expect(r, role).toEqual({
        code: "permission_denied",
        stable: "identity_authority_no_self_elevation",
      });
    }
    expect(await roleOf(chair.userId)).toBe("chairman");
  });

  it("the head of licensing and the inspector cannot take each other's role (and key) themselves", async () => {
    for (const [who, from, to] of [
      [head, "head_of_licensing", "inspector"],
      [inspector, "inspector", "head_of_licensing"],
    ] as const) {
      const r = await refusal(
        identity.changeAuthorityMember(
          { idempotencyKey: idem(), userId: who.userId, role: to },
          { authData: officialAuth(who.userId, from, true) },
        ),
      );
      expect(r, from).toEqual({
        code: "permission_denied",
        stable: "identity_authority_no_self_elevation",
      });
      expect(await roleOf(who.userId), from).toBe(from);
    }
  });

  it("an administrator still gives another official a role carrying it", async () => {
    const r = await identity.changeAuthorityMember(
      { idempotencyKey: idem(), userId: analyst.userId, role: "inspector" },
      { authData: officialAuth(chair.userId, "chairman", true) },
    );
    expect(r.member.role).toBe("inspector");
  });

  it("a self-sent invitation never raises one's own role to one carrying it", async () => {
    const inv = await createAuthorityInvitation(
      authorityId,
      {
        email: chair.email,
        role: "head_of_licensing",
        admin: false,
        reach: { allReach: true, officeIds: [], areaIds: [], sports: null },
      },
      { userId: chair.userId, name: "Chair" },
    );
    // Accepting is a personal call, made from the person's own (academy-realm) session.
    const chairAsPerson = authAs({ tenantID: null, userID: chair.userId });
    const r = await refusal(
      identity.acceptAuthorityInvitation({ token: inv.token }, { authData: chairAsPerson }),
    );
    expect(r).toEqual({
      code: "failed_precondition",
      stable: "identity_authority_invitation_unusable",
    });
    expect(await roleOf(chair.userId)).toBe("chairman");
    // Rolled back: nothing burnt, nothing joined.
    expect((await identity.authorityInvitation({ token: inv.token })).state).toBe("open");
  });
});
