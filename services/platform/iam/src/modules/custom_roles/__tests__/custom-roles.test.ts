import { newPublicId } from "@academorix/db";
import { API_KEY_GROUPS, ACADEMORIX_PERMISSIONS } from "@academorix/iam";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";

async function member(tenantId: string): Promise<string> {
  const userId = newPublicId("user");
  await identity.addMembership({ userId, tenantId, personas: [], requireVerified: false });
  return userId;
}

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

const perm = (permission: string, path: string) => ({
  ...grant("x", path),
  role: null,
  permission,
});

const everyGroup = Object.fromEntries(API_KEY_GROUPS.map((g) => [g.id, "full"]));

describe("custom roles", () => {
  let A: Awaited<ReturnType<typeof provision>>;
  let B: Awaited<ReturnType<typeof provision>>;
  let roleA: { id: string };

  beforeAll(async () => {
    A = await provision("cra");
    B = await provision("crb");
    roleA = await iam.createCustomRole(
      { idempotencyKey: idem(), name: "Reception plus", groups: { users_access: "read" } },
      { authData: A.owner },
    );
  });

  it("creates, lists and edits a role; a duplicate name is refused", async () => {
    const list = await iam.listCustomRoles({ authData: A.owner });
    expect(list.items.map((r) => r.id)).toContain(roleA.id);
    await expect(
      iam.createCustomRole(
        { idempotencyKey: idem(), name: "reception PLUS", groups: { users_access: "read" } },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "already_exists" });
    const edited = await iam.updateCustomRole(
      { idempotencyKey: idem(), id: roleA.id, description: "Front of house" },
      { authData: A.owner },
    );
    expect(edited.description).toBe("Front of house");
  });

  it("refuses an unknown group and an empty role", async () => {
    await expect(
      iam.createCustomRole(
        { idempotencyKey: idem(), name: "Bad one", groups: { nope: "full" } },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      iam.createCustomRole(
        { idempotencyKey: idem(), name: "Empty one", groups: {} },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("never holds a restricted permission or iam.grants.manage, even with every group", async () => {
    const r = await iam.createCustomRole(
      { idempotencyKey: idem(), name: "Everything allowed", groups: everyGroup },
      { authData: A.owner },
    );
    expect(r.permissions).not.toContain("iam.grants.manage");
    for (const p of r.permissions)
      expect(ACADEMORIX_PERMISSIONS.info(p as never).restricted, p).toBeFalsy();
  });

  it("can't exceed its creator: a limited manager can't create a wider role", async () => {
    const limited = authAs({
      tenantID: A.tenantId,
      grants: [perm("iam.grants.manage", A.rootPath), perm("iam.grants.view", A.rootPath)],
    });
    await expect(
      iam.createCustomRole(
        { idempotencyKey: idem(), name: "Too wide", groups: everyGroup },
        { authData: limited },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("can't be given beyond the giver's own permissions at that scope", async () => {
    const wide = await iam.createCustomRole(
      { idempotencyKey: idem(), name: "Wide for giving", groups: everyGroup },
      { authData: A.owner },
    );
    const limited = authAs({
      tenantID: A.tenantId,
      grants: [perm("iam.grants.manage", A.rootPath), perm("iam.grants.view", A.rootPath)],
    });
    await expect(
      iam.createGrant(
        {
          idempotencyKey: idem(),
          subjectUserId: await member(A.tenantId),
          role: `custom:${wide.id}`,
          scopeId: A.rootScopeId,
        },
        { authData: limited },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("is given like a built-in role, resolves to permissions, and blocks delete while held", async () => {
    const user = await member(A.tenantId);
    const g = await iam.createGrant(
      {
        idempotencyKey: idem(),
        subjectUserId: user,
        role: `custom:${roleA.id}`,
        scopeId: A.rootScopeId,
      },
      { authData: A.owner },
    );
    expect(g).toMatchObject({ role: `custom:${roleA.id}`, status: "active" });
    const r = await iam.resolve({ userID: user, tenantID: A.tenantId });
    expect(r.grants.every((x) => x.role === null)).toBe(true);
    expect(r.grants.map((x) => x.permission)).toContain("iam.grants.view");
    expect(r.grantedPaths).toEqual([A.rootPath]);

    const listed = await iam.listCustomRoles({ authData: A.owner });
    expect(listed.items.find((x) => x.id === roleA.id)?.memberCount).toBe(1);

    await expect(
      iam.deleteCustomRole({ id: roleA.id }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "failed_precondition" });

    await iam.revokeGrant({ id: g.id }, { authData: A.owner });
    expect(await iam.deleteCustomRole({ id: roleA.id }, { authData: A.owner })).toEqual({
      deleted: true,
    });
    const after = await iam.resolve({ userID: user, tenantID: A.tenantId });
    expect(after.grants).toEqual([]);
  });

  it("refuses conditions on a custom-role grant; an invite with a custom role is created", async () => {
    const fresh = await iam.createCustomRole(
      { idempotencyKey: idem(), name: "Cond test", groups: { users_access: "read" } },
      { authData: A.owner },
    );
    await expect(
      iam.createGrant(
        {
          idempotencyKey: idem(),
          subjectUserId: await member(A.tenantId),
          role: `custom:${fresh.id}`,
          scopeId: A.rootScopeId,
          conditions: ["own-teams"],
        },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    const inv = await iam.createStaffInvite(
      {
        idempotencyKey: idem(),
        email: `${testSlug("crinv")}@example.test`,
        role: `custom:${fresh.id}`,
      },
      { authData: A.owner },
    );
    expect(inv).toMatchObject({ role: `custom:${fresh.id}`, status: "pending" });
  });

  it("isolation: tenant B can't list, read, update, delete or give tenant A's role", async () => {
    const r = await iam.createCustomRole(
      { idempotencyKey: idem(), name: "A only", groups: { users_access: "read" } },
      { authData: A.owner },
    );
    const list = await iam.listCustomRoles({ authData: B.owner });
    expect(list.items.map((x) => x.id)).not.toContain(r.id);
    await expect(
      iam.updateCustomRole(
        { idempotencyKey: idem(), id: r.id, name: "Mine" },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(iam.deleteCustomRole({ id: r.id }, { authData: B.owner })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      iam.createGrant(
        {
          idempotencyKey: idem(),
          subjectUserId: await member(B.tenantId),
          role: `custom:${r.id}`,
          scopeId: B.rootScopeId,
        },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
