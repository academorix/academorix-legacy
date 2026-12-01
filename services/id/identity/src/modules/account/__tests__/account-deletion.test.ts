import { describe, expect, it } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import { OWNER_DELETION_REFUSED } from "../actions/account-deletion.action";

/*
 * Spec 054 B9, ACA-2774: the SOLE owner of an academy can't delete their account (the academy would
 * be left without an owner); a co-owner, and everyone else, can. Handing ownership over and then
 * deleting is in iam ownership-transfer.test.ts (it needs both services' transfers).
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
  return {
    ...t,
    owner,
    me: authAs({ tenantID: t.tenantId, userID: u.userId, grants: [grant(role, t.rootPath)] }),
  };
}

describe("POST /identity/me/deletion", () => {
  it("refuses an academy's sole owner with the transfer-ownership message", async () => {
    const { me } = await academyWith("owner");
    await expect(
      identity.requestDeletion({ idempotencyKey: idem() }, { authData: me }),
    ).rejects.toMatchObject({ code: "failed_precondition", message: OWNER_DELETION_REFUSED });
  });

  it("accepts an owner with a co-owner: the academy keeps an owner", async () => {
    const t = await academyWith("owner");
    const co = await identity.createUser({
      email: `${testSlug("del-co")}@example.test`,
      name: "Co Owner",
      password: null,
      givenName: "Co",
      familyName: "Owner",
    });
    await identity.addMembership({ userId: co.userId, tenantId: t.tenantId, personas: [] });
    await iam.createGrant(
      { idempotencyKey: idem(), subjectUserId: co.userId, role: "owner", scopeId: t.rootScopeId },
      { authData: t.owner },
    );
    await expect(
      identity.requestDeletion({ idempotencyKey: idem() }, { authData: t.me }),
    ).resolves.toBeFalsy();
  });

  it("accepts a member who is not an owner", async () => {
    const { me } = await academyWith("front_desk");
    await expect(
      identity.requestDeletion({ idempotencyKey: idem() }, { authData: me }),
    ).resolves.toBeFalsy(); // a void endpoint answers null in-process
  });
});
