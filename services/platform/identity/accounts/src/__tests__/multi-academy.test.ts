import { randomBytes } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";
import { accounts as identity, tenancy } from "~encore/clients";

import { authAs, grant, testSlug } from "#lib/testing";

/*
 * Spec 057 V.18 `multiAcademyMembers`: an academy learns only whether ITS member belongs to two
 * or more academies (for the push label) — never about a user who isn't its member.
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

async function user(label: string) {
  return identity.createUser({
    email: `${testSlug(label)}@example.test`,
    name: "Layla Haddad",
    password: randomBytes(18).toString("base64url"),
    givenName: "Layla",
    familyName: "Haddad",
  });
}

const join = (userId: string, tenantId: string) =>
  identity.addMembership({ userId, tenantId, personas: [], requireVerified: false });

describe("identity: multiAcademyMembers", () => {
  let A: Awaited<ReturnType<typeof provision>>;
  let B: Awaited<ReturnType<typeof provision>>;
  let C: Awaited<ReturnType<typeof provision>>;
  let both: { userId: string };
  let onlyA: { userId: string };
  let onlyB: { userId: string };

  beforeAll(async () => {
    [A, B, C] = await Promise.all([provision("maa"), provision("mab"), provision("mac")]);
    [both, onlyA, onlyB] = await Promise.all([user("mab"), user("maa1"), user("mab1")]);
    await join(both.userId, A.tenantId);
    await join(both.userId, B.tenantId);
    await join(onlyA.userId, A.tenantId);
    await join(onlyB.userId, B.tenantId);
  });

  it("answers yes for a member of two academies and no for a single-academy member", async () => {
    const r = await identity.multiAcademyMembers(
      { userIds: [both.userId, onlyA.userId] },
      { authData: A.owner },
    );
    expect(r.userIds).toEqual([both.userId]);
  });

  it("never answers for a user outside the caller's academy", async () => {
    const r = await identity.multiAcademyMembers(
      { userIds: [both.userId, onlyB.userId] },
      { authData: C.owner },
    );
    expect(r.userIds).toEqual([]);
  });
});
