import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import type { GrantData } from "../../../../../service-kit/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../service-kit/testing";

/*
 * V3: what a conversion of this service to a declaration (service.declaration.ts, queries) must
 * not change, pinned on the hand-written endpoints BEFORE the move and run again after it. For
 * the 2 declarable reads (listCustomRoles, staffInvites):
 *   - no active academy is refused with failed_precondition, before any permission check;
 *   - `iam.grants.view` anywhere in the caller's grants (null scope): a guardian and a branch
 *     manager are refused with permission_denied; the permission granted directly on one team
 *     is enough;
 *   - the answer shape (the top-level keys), a saved item shows, another academy's does not;
 *   - staffInvites' `canInvite` stays the caller's own `iam.grants.manage` answer.
 * Volatile fields (ids, times) are never compared across runs.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : String(e);
  }
};

const keys = (o: object) => Object.keys(o).sort();

const perm = (permission: string, path: string): GrantData => ({
  ...grant("x", path),
  role: null,
  permission,
});

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [{ sportKey: "football", enabled: true }],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const ownerUser = await identity.createUser({
    email: `${testSlug(`${tag}o`)}@example.test`,
    name: "Olivia Owner",
    password: null,
    givenName: "Olivia",
    familyName: "Owner",
  });
  const owner = authAs({
    tenantID: t.tenantId,
    userID: ownerUser.userId,
    grants: [grant("owner", t.rootPath)],
    name: "Olivia Owner",
  });
  await tenancy.setAcademyPlan({ plan: "pro", source: "self_serve" }, { authData: owner });
  await iam.grantFounder({ authData: owner });
  return { ...t, owner };
}

let A: Awaited<ReturnType<typeof academy>>;
let B: Awaited<ReturnType<typeof academy>>;
let teamPath = "";
let roleId = "";
const inviteEmail = `${testSlug("declinv")}@example.test`;

beforeAll(async () => {
  A = await academy("decla");
  B = await academy("declb");
  const branch = await tenancy.saveScopeNode(
    { idempotencyKey: idem(), type: "branch", parentId: A.rootScopeId, name: "Main" },
    { authData: A.owner },
  );
  const team = await tenancy.saveScopeNode(
    { idempotencyKey: idem(), type: "team", parentId: branch.id, name: "U12" },
    { authData: A.owner },
  );
  teamPath = team.path;
  roleId = (
    await iam.createCustomRole(
      { idempotencyKey: idem(), name: "Order desk", groups: { users_access: "read" } },
      { authData: A.owner },
    )
  ).id;
  await iam.createStaffInvite(
    { idempotencyKey: idem(), email: inviteEmail, name: "Ada Admin", role: "admin" },
    { authData: A.owner },
  );
});

/** Callers of academy A that every declared read refuses, with the code each gets today. */
const refused = () => [
  { who: "no active academy", authData: authAs({ tenantID: null }), code: "failed_precondition" },
  {
    who: "a guardian",
    authData: authAs({
      tenantID: A.tenantId,
      grants: [{ ...grant("guardian", A.rootPath), conditions: ["own-children"] }],
    }),
    code: "permission_denied",
  },
  {
    who: "a branch manager (no iam.grants.view)",
    authData: authAs({ tenantID: A.tenantId, grants: [grant("branch_manager", A.rootPath)] }),
    code: "permission_denied",
  },
  {
    who: "a member with no grant",
    authData: authAs({ tenantID: A.tenantId }),
    code: "permission_denied",
  },
];

describe("listCustomRoles (GET /iam/custom-roles)", () => {
  it("refuses who it refuses today, with the same code", async () => {
    for (const r of refused())
      expect([r.who, await code(iam.listCustomRoles({ authData: r.authData }))]).toEqual([
        r.who,
        r.code,
      ]);
  });

  it("the owner's answer: shape, the saved role with its counts", async () => {
    const res = await iam.listCustomRoles({ authData: A.owner });
    expect(keys(res)).toEqual(["items"]);
    const role = res.items.find((r) => r.id === roleId)!;
    expect(keys(role)).toEqual([
      "createdAt",
      "description",
      "groups",
      "id",
      "memberCount",
      "name",
      "permissions",
      "updatedAt",
    ]);
    expect(role).toMatchObject({
      name: "Order desk",
      description: null,
      groups: { users_access: "read" },
      memberCount: 0,
    });
    expect(role.permissions.length).toBeGreaterThan(0);
  });

  it("iam.grants.view on one team is enough (any scope)", async () => {
    const viewer = authAs({ tenantID: A.tenantId, grants: [perm("iam.grants.view", teamPath)] });
    const res = await iam.listCustomRoles({ authData: viewer });
    expect(res.items.map((r) => r.id)).toContain(roleId);
  });

  it("another academy's owner never sees the role", async () => {
    const res = await iam.listCustomRoles({ authData: B.owner });
    expect(res.items.map((r) => r.id)).not.toContain(roleId);
  });
});

describe("staffInvites (GET /iam/invites)", () => {
  it("refuses who it refuses today, with the same code", async () => {
    for (const r of refused())
      expect([r.who, await code(iam.staffInvites({ authData: r.authData }))]).toEqual([
        r.who,
        r.code,
      ]);
  });

  it("the owner's answer: shape, the open invite, the login counts, canInvite", async () => {
    const res = await iam.staffInvites({ authData: A.owner });
    expect(keys(res)).toEqual(["canInvite", "invites", "staffLogins"]);
    expect(res.canInvite).toBe(true);
    expect(res.staffLogins).toEqual({ used: 1, pending: 1 });
    expect(res.invites).toHaveLength(1);
    const inv = res.invites[0]!;
    expect(keys(inv)).toEqual([
      "acceptedAt",
      "createdAt",
      "email",
      "expiresAt",
      "id",
      "invitedByName",
      "name",
      "role",
      "scopeIds",
      "status",
    ]);
    expect(inv).toMatchObject({
      email: inviteEmail,
      name: "Ada Admin",
      role: "admin",
      scopeIds: [A.rootScopeId],
      status: "pending",
      invitedByName: "Olivia Owner",
      acceptedAt: null,
    });
  });

  it("iam.grants.view on one team reads the list; canInvite stays false without manage", async () => {
    const viewer = authAs({ tenantID: A.tenantId, grants: [perm("iam.grants.view", teamPath)] });
    const res = await iam.staffInvites({ authData: viewer });
    expect(res.canInvite).toBe(false);
    expect(res.invites.map((i) => i.email)).toEqual([inviteEmail]);
  });

  it("another academy's owner never sees the invite", async () => {
    const res = await iam.staffInvites({ authData: B.owner });
    expect(res.invites.map((i) => i.email)).not.toContain(inviteEmail);
    expect(res.staffLogins.pending).toBe(0);
  });
});
