import { describe, expect, it } from "vitest";
import { iam, accounts as identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import { OWNER_DELETION_REFUSED } from "../actions/account-deletion.action";

/*
 * Spec 054 B9: an academy owner can't delete their account (the academy would be left without
 * an owner); everyone else can.
 */

async function academyWith(role: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "Deletion group",
    slug: testSlug("del"),
    name: "Deletion academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  const u = await identity.createUser({
    email: `${testSlug("del")}@example.test`,
    name: "Deletion Test",
    password: null,
    givenName: "Deletion",
    familyName: "Test",
  });
  await identity.addMembership({ userId: u.userId, tenantId: t.tenantId, personas: [] });
  await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: u.userId, role, scopeId: t.rootScopeId },
    { authData: owner },
  );
  return authAs({ tenantID: t.tenantId, userID: u.userId, grants: [grant(role, t.rootPath)] });
}

describe("POST /identity/me/deletion", () => {
  it("refuses an academy owner with the transfer-ownership message", async () => {
    const me = await academyWith("owner");
    await expect(
      identity.requestDeletion({ idempotencyKey: idem() }, { authData: me }),
    ).rejects.toMatchObject({ code: "failed_precondition", message: OWNER_DELETION_REFUSED });
  });

  it("accepts a member who is not an owner", async () => {
    const me = await academyWith("front_desk");
    await expect(
      identity.requestDeletion({ idempotencyKey: idem() }, { authData: me }),
    ).resolves.toBeFalsy(); // a void endpoint answers null in-process
  });
});
