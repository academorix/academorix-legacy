import { beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { authAs } from "../lib/synthetic-auth";
import { testSlug } from "../lib/testing";
import { getAuth } from "./better-auth";

/*
 * A staff-typed address: the account is created unverified, the academy membership stays
 * `pending` (inert), and proving the address through Better Auth activates it.
 */
describe("invite membership waits for email verification", () => {
  let tenantId = "";
  let userId = "";
  const email = `${testSlug("inv")}@example.test`;

  beforeAll(async () => {
    tenantId = (
      await tenancy.provisionTenant({
        businessType: "academy",
        brandColor: "#123456",
        reportingCurrency: "AED",
        sports: [],
        flags: {},
        scopeConfig: { enabled: ["academy", "team"] },
        accountId: null,
        accountName: "Invite group",
        slug: testSlug("inv"),
        name: "Invite Academy",
      })
    ).tenantId;
    userId = (
      await identity.createUser({
        email,
        name: "Typo Person",
        password: null,
        givenName: "Typo",
        familyName: "Person",
        verified: false,
      })
    ).userId;
  });

  const tenants = async () =>
    (
      await identity.myMemberships({ authData: authAs({ tenantID: null, userID: userId }) })
    ).memberships.map((m) => m.tenantId);

  it("stays pending (no access) while the address is unverified", async () => {
    const m = await identity.addMembership({
      userId,
      tenantId,
      personas: ["family"],
      requireVerified: true,
    });
    expect(m.active).toBe(false);
    expect(await tenants()).toEqual([]);
  });

  it("activates once the address is verified", async () => {
    const { entry } = await identity.signupOutbox({ email });
    expect(entry?.kind).toBe("verify_email");
    await getAuth().api.verifyEmail({
      query: { token: new URL(entry!.url).searchParams.get("token")! },
    });
    expect(await tenants()).toEqual([tenantId]);
  });
});
