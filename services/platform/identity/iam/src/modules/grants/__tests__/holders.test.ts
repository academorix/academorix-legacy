import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, accounts as identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import type { TeamCoachV1 } from "../../../../../tenancy/src/infra/topics";
import { ownTeamRolesWith, roleSeniority } from "../actions/holders.action";
import { getOrm as iamOrm } from "../../../database/orm";
import { onTeamCoachesChanged } from "../services/team-coaches.service";

/*
 * permissionHolders (holders.ts): console-role holders of a permission, per tenant; and
 * effectiveHolders / activeStaff (iam's full resolution, at the end).
 */

async function provision(label: string) {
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
    scopeConfig: { enabled: ["academy", "team"] },
  });
  return { ...t, owner: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }) };
}

describe("iam.permissionHolders", () => {
  let A: Awaited<ReturnType<typeof provision>>;
  let B: Awaited<ReturnType<typeof provision>>;
  const finance = newPublicId("user");
  const desk = newPublicId("user");
  const revoked = newPublicId("user");

  beforeAll(async () => {
    A = await provision("hola");
    B = await provision("holb");
    const give = (subjectUserId: string, role: string) =>
      identity
        .addMembership({
          userId: subjectUserId,
          tenantId: A.tenantId,
          personas: [],
          requireVerified: false,
        })
        .then(() =>
          iam.createGrant(
            { idempotencyKey: idem(), subjectUserId, role, scopeId: A.rootScopeId },
            { authData: A.owner },
          ),
        );
    await give(finance, "finance");
    await give(desk, "front_desk");
    const g = await give(revoked, "admin");
    await iam.revokeGrant({ id: g.id }, { authData: A.owner });
  });

  it("lists active console-role holders of the permission, with their role", async () => {
    const { holders } = await iam.permissionHolders(
      { permission: "cases.manage" },
      { authData: A.owner },
    );
    expect(holders).toContainEqual({ userId: finance, role: "finance" });
    expect(holders.map((h) => h.userId)).not.toContain(revoked);
  });

  it("is per tenant and refuses an unknown permission", async () => {
    const other = await iam.permissionHolders(
      { permission: "cases.manage" },
      { authData: B.owner },
    );
    expect(other.holders.map((h) => h.userId)).not.toContain(finance);
    await expect(
      iam.permissionHolders({ permission: "nope.nothing" }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});

describe("ownTeamRolesWith", () => {
  it("names the coach roles holding a permission under own teams, never other conditions", () => {
    expect(ownTeamRolesWith("development.pb.approve")).toEqual(["head_coach", "coach"]);
    expect(ownTeamRolesWith("events.cancel")).toEqual(["head_coach"]);
    // A guardian's own-children grant is not a coach's; nobody resolves it here.
    expect(ownTeamRolesWith("invoices.pay")).toEqual([]);
    expect(ownTeamRolesWith("approvals.view")).toEqual([]);
  });
});

describe("iam.permissionHolders includeConditional (own-teams coaches)", () => {
  let A: Awaited<ReturnType<typeof provision>>;
  let B: Awaited<ReturnType<typeof provision>>;
  const head = newPublicId("user");
  const assistant = newPublicId("user");
  const otherTeamCoach = newPublicId("user");
  const coachB = newPublicId("user");
  const u10 = () => `${A.rootPath}.u10`;
  const u12 = () => `${A.rootPath}.u12`;
  const bTeam = () => `${B.rootPath}.u10`;

  const coach = (userId: string, role: TeamCoachV1["role"]): TeamCoachV1 => ({
    staffId: newPublicId("staff"),
    userId,
    name: "Coach",
    title: "Coach",
    role,
  });
  /** The team page lists coaches: iam gives each a coach-role grant on the team node. */
  const team = (tenantId: string, scopePath: string, coaches: TeamCoachV1[]) => {
    const teamId = newPublicId("team");
    return onTeamCoachesChanged({
      version: 1,
      dedupeKey: `team:${teamId}:1`,
      tenantId,
      kind: "updated",
      revision: 1,
      team: {
        teamId,
        scopeId: toPublicId("scope", fromPublicId("team", teamId)),
        scopePath,
        status: "active",
        coaches,
      } as never,
      occurredAt: new Date().toISOString(),
    });
  };
  const ids = (r: { holders: { userId: string }[] }) => r.holders.map((h) => h.userId);

  beforeAll(async () => {
    A = await provision("holca");
    B = await provision("holcb");
    await team(A.tenantId, u10(), [coach(head, "head_coach"), coach(assistant, "assistant")]);
    await team(A.tenantId, u12(), [coach(otherTeamCoach, "assistant")]);
    await team(B.tenantId, bTeam(), [coach(coachB, "head_coach")]);
  });

  it("is off by default: a coach's own-teams grant is not listed (no caller widens)", async () => {
    const r = await iam.permissionHolders(
      { permission: "development.pb.approve", coversPath: u10() },
      { authData: A.owner },
    );
    expect(ids(r)).not.toContain(head);
    expect(ids(r)).not.toContain(assistant);
  });

  it("lists the coaches of the record's team, with their role, and only theirs", async () => {
    const r = await iam.permissionHolders(
      {
        permission: "development.pb.approve",
        coversPath: `${u10()}.card`,
        includeConditional: true,
      },
      { authData: A.owner },
    );
    expect(r.holders).toContainEqual({ userId: head, role: "head_coach" });
    expect(r.holders).toContainEqual({ userId: assistant, role: "coach" });
    expect(ids(r)).not.toContain(otherTeamCoach);
    expect(ids(r)).not.toContain(coachB);
  });

  it("follows the role's own conditions: events.cancel is the head coach's, not the assistant's", async () => {
    const r = await iam.permissionHolders(
      { permission: "events.cancel", coversPath: u10(), includeConditional: true },
      { authData: A.owner },
    );
    expect(ids(r)).toContain(head);
    expect(ids(r)).not.toContain(assistant);
  });

  it("a record above the teams (the academy root) is no coach's own team", async () => {
    const r = await iam.permissionHolders(
      { permission: "development.pb.approve", coversPath: A.rootPath, includeConditional: true },
      { authData: A.owner },
    );
    expect(ids(r)).not.toContain(head);
    expect(ids(r)).not.toContain(otherTeamCoach);
  });

  it("needs the record's scope", async () => {
    await expect(
      iam.permissionHolders(
        { permission: "development.pb.approve", includeConditional: true },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("is per tenant: academy B's coach is never listed for A, and B can't read A's coaches", async () => {
    const forB = await iam.permissionHolders(
      { permission: "development.pb.approve", coversPath: bTeam(), includeConditional: true },
      { authData: B.owner },
    );
    expect(forB.holders).toContainEqual({ userId: coachB, role: "head_coach" });
    expect(ids(forB)).not.toContain(head);

    // B's caller naming A's team path: RLS keeps A's grants out.
    const probe = await iam.permissionHolders(
      { permission: "development.pb.approve", coversPath: u10(), includeConditional: true },
      { authData: B.owner },
    );
    expect(ids(probe)).not.toContain(head);
    expect(ids(probe)).not.toContain(assistant);
  });
});

describe("iam.pathHolders keeps each user's most senior role", () => {
  it("a coach who is also the team's head coach comes back as head coach, whatever the row order", async () => {
    const A = await provision("holpa");
    const B = await provision("holpb");
    const teamNode = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "team", parentId: A.rootScopeId, name: "U10" },
      { authData: A.owner },
    );
    const both = newPublicId("user");
    const plain = newPublicId("user");
    const give = async (subjectUserId: string, role: string) =>
      iam.createGrant(
        { idempotencyKey: idem(), subjectUserId, role, scopeId: teamNode.id },
        { authData: A.owner },
      );
    for (const userId of [both, plain])
      await identity.addMembership({
        userId,
        tenantId: A.tenantId,
        personas: [],
        requireVerified: false,
      });
    // The junior grant first, so a "first row wins" read would answer coach.
    await give(both, "coach");
    await give(both, "head_coach");
    await give(plain, "coach");

    const { holders } = await iam.pathHolders({ scopePath: teamNode.path }, { authData: A.owner });
    expect(holders.filter((h) => h.userId === both)).toEqual([
      { userId: both, role: "head_coach" },
    ]);
    expect(holders).toContainEqual({ userId: plain, role: "coach" });

    // Another academy never sees them.
    const other = await iam.pathHolders({ scopePath: teamNode.path }, { authData: B.owner });
    expect(other.holders.map((h) => h.userId)).not.toContain(both);
  });
});

describe("roleSeniority", () => {
  it("orders the catalogue owner first, head coach before coach, unknown last", () => {
    expect(roleSeniority("owner")).toBeLessThan(roleSeniority("admin"));
    expect(roleSeniority("head_coach")).toBeLessThan(roleSeniority("coach"));
    expect(roleSeniority("coach")).toBeLessThan(roleSeniority("guardian"));
    expect(roleSeniority("nope")).toBeGreaterThan(roleSeniority("viewer"));
  });
});

/*
 * effectiveHolders and activeStaff (staff official photos, review 2026-11-14 H1 / M1): iam's full
 * resolution — custom roles and direct permission grants count, dates are applied, a family role
 * is never staff.
 */
describe("iam.effectiveHolders and iam.activeStaff", () => {
  let A: Awaited<ReturnType<typeof provision>>;
  let B: Awaited<ReturnType<typeof provision>>;
  const admin = newPublicId("user");
  const viaCustom = newPublicId("user");
  const direct = newPublicId("user");
  const desk = newPublicId("user");
  const guardian = newPublicId("user");
  const expired = newPublicId("user");
  const later = newPublicId("user");
  const customOnly = newPublicId("user");

  const join = (userId: string, t = A) =>
    identity.addMembership({ userId, tenantId: t.tenantId, personas: [], requireVerified: false });
  const give = async (
    subjectUserId: string,
    what: { role?: string; permission?: string; startsAt?: string; conditions?: string[] },
  ) => {
    await join(subjectUserId);
    return iam.createGrant(
      { idempotencyKey: idem(), subjectUserId, scopeId: A.rootScopeId, ...what },
      { authData: A.owner },
    );
  };

  beforeAll(async () => {
    A = await provision("holea");
    B = await provision("holeb");
    const reviewers = await iam.createCustomRole(
      { idempotencyKey: idem(), name: "Photo reviewers", groups: { staff: "full" } },
      { authData: A.owner },
    );
    const readers = await iam.createCustomRole(
      { idempotencyKey: idem(), name: "Reception readers", groups: { users_access: "read" } },
      { authData: A.owner },
    );
    await give(admin, { role: "admin" });
    await give(viaCustom, { role: `custom:${reviewers.id}` });
    await give(direct, { permission: "staff.photos.review" });
    await give(desk, { role: "front_desk" });
    await give(guardian, { role: "guardian", conditions: ["own-children"] });
    await give(customOnly, { role: `custom:${readers.id}` });
    const old = await give(expired, { role: "admin" });
    // An expired grant (createGrant refuses a past end): moved into the past directly.
    await withTenant(await iamOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `UPDATE grants SET expires_at = now() - interval '1 day', starts_at = now() - interval '2 days' WHERE id = ?::uuid`,
        [fromPublicId("grant", old.id)],
      ),
    );
    await give(later, { role: "admin", startsAt: new Date(Date.now() + 86_400_000).toISOString() });
  });

  it("counts every active holder: built-in, custom role and direct grant; not expired or future", async () => {
    const { userIds } = await iam.effectiveHolders(
      { permission: "staff.photos.review" },
      { authData: A.owner },
    );
    expect(userIds).toEqual(expect.arrayContaining([admin, viaCustom, direct]));
    for (const u of [desk, guardian, expired, later, customOnly]) expect(userIds).not.toContain(u);
    const other = await iam.effectiveHolders(
      { permission: "staff.photos.review" },
      { authData: B.owner },
    );
    expect(other.userIds).not.toContain(admin);
    await expect(
      iam.effectiveHolders({ permission: "nope.nothing" }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("activeStaff: custom-role staff count; a guardian, an expired or a future grant does not", async () => {
    const all = [admin, viaCustom, direct, desk, guardian, expired, later, customOnly, "junk"];
    const { userIds } = await iam.activeStaff({ userIds: all }, { authData: A.owner });
    expect(new Set(userIds)).toEqual(new Set([admin, viaCustom, desk, customOnly]));
    // A direct permission grant is not a role: it never makes its holder staff.
    expect(userIds).not.toContain(direct);
    expect((await iam.activeStaff({ userIds: all }, { authData: B.owner })).userIds).toEqual([]);
  });
});
