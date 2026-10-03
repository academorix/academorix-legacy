import { randomBytes } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { idem, testSlug } from "../lib/testing";
import { resolveAuth } from "./auth";
import { getAuth } from "./better-auth";

/*
 * One account, two academies, one person in both (ported from the retired fixture suite):
 * memberships list both, switching moves the session and is idempotent per key.
 */

// A throwaway credential minted per run — never a fixed value in a file.
const password = randomBytes(18).toString("base64url");

describe("switch-tenant across an account's academies", () => {
  let A: { accountId: string; tenantId: string };
  let B: { tenantId: string };
  let token = "";

  beforeAll(async () => {
    const base = {
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
    };
    A = await tenancy.provisionTenant({
      ...base,
      accountId: null,
      accountName: "Switch group",
      slug: testSlug("swa"),
      name: "Switch Elite",
    });
    B = await tenancy.provisionTenant({
      ...base,
      accountId: A.accountId,
      accountName: "Switch group",
      slug: testSlug("swb"),
      name: "Switch Ace",
    });
    const email = `${testSlug("sw")}@example.test`;
    const user = await identity.createUser({
      email,
      name: "Reem Owner",
      password,
      givenName: "Reem",
      familyName: "Owner",
    });
    for (const tenantId of [A.tenantId, B.tenantId])
      await identity.addMembership({ userId: user.userId, tenantId, personas: ["family"] });
    token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
  });

  it("the person belongs to both academies of the account", async () => {
    const a = await resolveAuth({ authorization: `Bearer ${token}` });
    const { memberships } = await identity.myMemberships({ authData: a });
    expect(memberships.map((m) => m.tenantId).sort()).toEqual([A.tenantId, B.tenantId].sort());
  });

  it("switching moves the session and replays the same answer for the same key", async () => {
    const a = await resolveAuth({ authorization: `Bearer ${token}` });
    const key = idem();
    const first = await identity.switchTenant(
      { idempotencyKey: key, tenantId: B.tenantId },
      { authData: a },
    );
    const again = await identity.switchTenant(
      { idempotencyKey: key, tenantId: B.tenantId },
      { authData: a },
    );
    expect(again).toEqual(first);
    expect(first.tenant.id).toBe(B.tenantId);
    expect(first.tenant.name).toBe("Switch Ace");
    expect(first.memberships).toHaveLength(2);
    expect((await resolveAuth({ authorization: `Bearer ${token}` })).tenantID).toBe(B.tenantId);
  });
});
