import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";

/*
 * Organization grants (BL 2.12): tenancy materialises an organization role as one grant on the
 * academy root, tagged with the organization; changing or removing the role touches only those
 * grants, never one the academy gave directly. Bound per academy by AuthData.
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

const roles = async (userId: string, tenantId: string) =>
  (await iam.resolve({ userID: userId, tenantID: tenantId })).grants.map((g) => g.role).sort();

describe("organization grants", () => {
  let A: Awaited<ReturnType<typeof provision>>;
  let B: Awaited<ReturnType<typeof provision>>;
  let userId: string;
  const accountId = newPublicId("account");

  beforeAll(async () => {
    A = await provision("org-a");
    B = await provision("org-b");
    userId = newPublicId("user");
    await identity.addMembership({
      userId,
      tenantId: A.tenantId,
      personas: [],
      requireVerified: false,
    });
  });

  const sync = (tenantId: string, role: string | null) =>
    iam.syncOrganizationGrant(
      { subjectUserId: userId, accountId, role },
      { authData: authAs({ tenantID: tenantId }) },
    );

  it("gives the role on the root once, then keeps it", async () => {
    expect(await sync(A.tenantId, "admin")).toMatchObject({ outcome: "given" });
    expect(await sync(A.tenantId, "admin")).toMatchObject({ outcome: "kept" });
    expect(await roles(userId, A.tenantId)).toEqual(["admin"]);
  });

  it("a role change replaces the organization grant", async () => {
    expect(await sync(A.tenantId, "viewer")).toMatchObject({ outcome: "given" });
    expect(await roles(userId, A.tenantId)).toEqual(["viewer"]);
  });

  it("removing the organization role leaves a grant the academy gave directly", async () => {
    await iam.createGrant(
      { idempotencyKey: idem(), subjectUserId: userId, role: "front_desk", scopeId: A.rootScopeId },
      { authData: A.owner },
    );
    expect(await sync(A.tenantId, null)).toMatchObject({ outcome: "revoked" });
    expect(await roles(userId, A.tenantId)).toEqual(["front_desk"]);
    expect(await sync(A.tenantId, null)).toMatchObject({ outcome: "none" });
  });

  it("stays inside the bound academy", async () => {
    await sync(A.tenantId, "admin");
    expect(await roles(userId, B.tenantId)).toEqual([]);
  });

  it("refuses an unknown role", async () => {
    await expect(sync(A.tenantId, "dsl")).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("rootOwners lists active root owners only", async () => {
    const owner = newPublicId("user");
    await identity.addMembership({
      userId: owner,
      tenantId: B.tenantId,
      personas: [],
      requireVerified: false,
    });
    await iam.grantFounder({ authData: authAs({ tenantID: B.tenantId, userID: owner }) });
    const { userIds } = await iam.rootOwners({ authData: authAs({ tenantID: B.tenantId }) });
    expect(userIds).toEqual([owner]);
  });
});
