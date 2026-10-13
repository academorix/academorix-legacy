import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";

/* permissionHolders (holders.ts): console-role holders of a permission, per tenant. */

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
