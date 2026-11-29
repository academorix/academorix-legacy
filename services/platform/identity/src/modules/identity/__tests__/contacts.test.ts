import { randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { authAs, grant, testSlug } from "../../../../../../lib/testing";
import { db } from "../../../infra/database";

/*
 * `contacts` (internal, notifications' recipients): `verifiedPhone` is the member's own number only
 * once they verified it (FOLLOWUP-G / NS11: SMS and WhatsApp go only to a verified or
 * academy-entered number), and nothing is answered for a user outside the caller's academy.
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

const user = (label: string) =>
  identity.createUser({
    email: `${testSlug(label)}@example.test`,
    name: "Layla Haddad",
    password: randomBytes(18).toString("base64url"),
    givenName: "Layla",
    familyName: "Haddad",
  });

async function setPhone(userId: string, phone: string, verified: boolean) {
  const id = fromPublicId("user", userId);
  await db.exec`UPDATE "user" SET "phoneNumber" = ${phone}, "phoneNumberVerified" = ${verified} WHERE id = ${id}`;
}

const randomPhone = () => `+9715${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

describe("identity: contacts verifiedPhone", () => {
  let A: Awaited<ReturnType<typeof provision>>;
  let B: Awaited<ReturnType<typeof provision>>;
  let verified: { userId: string };
  let unverified: { userId: string };
  const phone = randomPhone();

  beforeAll(async () => {
    [A, B] = await Promise.all([provision("cta"), provision("ctb")]);
    [verified, unverified] = await Promise.all([user("ctv"), user("ctu")]);
    for (const u of [verified, unverified])
      await identity.addMembership({
        userId: u.userId,
        tenantId: A.tenantId,
        personas: [],
        requireVerified: false,
      });
    await setPhone(verified.userId, phone, true);
    await setPhone(unverified.userId, randomPhone(), false);
  });

  it("answers a verified number only", async () => {
    const r = await identity.contacts(
      { userIds: [verified.userId, unverified.userId] },
      { authData: A.owner },
    );
    const of = (id: string) => r.contacts.find((c) => c.userId === id);
    expect(of(verified.userId)?.verifiedPhone).toBe(phone);
    expect(of(unverified.userId)?.verifiedPhone).toBeNull();
  });

  it("never answers for a user outside the caller's academy", async () => {
    const r = await identity.contacts({ userIds: [verified.userId] }, { authData: B.owner });
    expect(r.contacts).toEqual([]);
  });
});
