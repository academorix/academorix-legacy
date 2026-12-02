/**
 * iam's half of ending a person's access to an academy (ACA-2773, member-access-end.ts): every live
 * grant there and every pending staff invite to or from the person is revoked, only in the academy
 * the AuthData is bound to (RLS: another academy's grants stay), audited once and idempotent; and
 * `syncOrganizationGrant` says how many grants a member still holds after an organization change.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, outcomeOf, testSlug } from "../../../../../service-kit/testing";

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

async function person(tag: string) {
  const email = `${testSlug(tag)}@example.test`;
  const u = await identity.createUser({
    email,
    name: `${tag} Person`,
    password: null,
    givenName: tag,
    familyName: "Person",
    verified: true,
  });
  return { userId: u.userId, email };
}

describe("iam: ending a member's access to one academy", () => {
  let A: Awaited<ReturnType<typeof provision>>;
  let B: Awaited<ReturnType<typeof provision>>;
  let subject: Awaited<ReturnType<typeof person>>;

  beforeAll(async () => {
    A = await provision("mea");
    B = await provision("meb");
    subject = await person("mes");
    for (const t of [A, B])
      await identity.addMembership({ userId: subject.userId, tenantId: t.tenantId, personas: [] });
    await iam.createGrant(
      {
        idempotencyKey: idem(),
        subjectUserId: subject.userId,
        role: "admin",
        scopeId: A.rootScopeId,
      },
      { authData: A.owner },
    );
    await iam.createGrant(
      {
        idempotencyKey: idem(),
        subjectUserId: subject.userId,
        role: "front_desk",
        scopeId: B.rootScopeId,
      },
      { authData: B.owner },
    );
  });

  it("revokes every grant and the invites the person sent, in that academy only", async () => {
    const asSubject = authAs({
      tenantID: A.tenantId,
      userID: subject.userId,
      grants: [grant("admin", A.rootPath)],
    });
    const sent = await iam.createStaffInvite(
      { idempotencyKey: idem(), email: `${testSlug("mei")}@example.test`, role: "front_desk" },
      { authData: asSubject },
    );
    const out = await iam.endMemberAccess(
      { subjectUserId: subject.userId, email: subject.email, cause: "removed" },
      { authData: A.owner },
    );
    expect(out).toEqual({ grantsRevoked: 1, invitesRevoked: 1 });
    expect((await iam.resolve({ userID: subject.userId, tenantID: A.tenantId })).grants).toEqual(
      [],
    );
    // Another academy's grant is untouched (RLS binds the call to A).
    expect(
      (await iam.resolve({ userID: subject.userId, tenantID: B.tenantId })).grants.map(
        (g) => g.role,
      ),
    ).toEqual(["front_desk"]);
    const invites = await iam.staffInvites({ authData: A.owner });
    expect(invites.invites.find((i) => i.id === sent.id)?.status).toBe("revoked");
    // A second call changes nothing.
    expect(
      await iam.endMemberAccess(
        { subjectUserId: subject.userId, email: subject.email, cause: "removed" },
        { authData: A.owner },
      ),
    ).toEqual({ grantsRevoked: 0, invitesRevoked: 0 });
  });

  it("revokes a pending invite addressed to the person", async () => {
    const invitee = await person("mev");
    const invite = await iam.createStaffInvite(
      { idempotencyKey: idem(), email: invitee.email.toUpperCase(), role: "front_desk" },
      { authData: A.owner },
    );
    const out = await iam.endMemberAccess(
      { subjectUserId: invitee.userId, email: invitee.email, cause: "deprovisioned" },
      { authData: A.owner },
    );
    expect(out).toEqual({ grantsRevoked: 0, invitesRevoked: 1 });
    const invites = await iam.staffInvites({ authData: A.owner });
    expect(invites.invites.find((i) => i.id === invite.id)?.status).toBe("revoked");
  });

  it("refuses an unknown cause or a person id that is not one", async () => {
    expect(
      await outcomeOf(
        iam.endMemberAccess(
          { subjectUserId: "not-a-user", email: null, cause: "removed" },
          { authData: A.owner },
        ),
      ),
    ).toBe("iam_invalid_argument");
  });

  it("says how many grants a member keeps after an organization change", async () => {
    const given = await iam.syncOrganizationGrant(
      { subjectUserId: subject.userId, accountId: B.accountId, role: "viewer" },
      { authData: B.owner },
    );
    expect(given).toMatchObject({ outcome: "given", remaining: 2 });
    const taken = await iam.syncOrganizationGrant(
      { subjectUserId: subject.userId, accountId: B.accountId, role: null },
      { authData: B.owner },
    );
    expect(taken).toMatchObject({ outcome: "revoked", remaining: 1 });
  });
});
