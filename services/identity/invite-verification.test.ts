import { beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { authAs } from "../lib/synthetic-auth";
import { testSlug } from "../lib/testing";
import { getAuth } from "./better-auth";
import { reconcilePendingMemberships } from "./pending-reconcile";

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
    // No flag: verification is required by default.
    const m = await identity.addMembership({ userId, tenantId, personas: ["family"] });
    expect(m.active).toBe(false);
    expect(await tenants()).toEqual([]);
  });

  it("an explicit opt-out (signed-in staff, owner, seed) is active at once", async () => {
    const other = (
      await identity.createUser({
        email: `${testSlug("inv2")}@example.test`,
        name: "Unverified Staff",
        password: null,
        givenName: "U",
        familyName: "S",
        verified: false,
      })
    ).userId;
    const m = await identity.addMembership({
      userId: other,
      tenantId,
      personas: [],
      requireVerified: false,
    });
    expect(m.active).toBe(true);
  });

  it("verification alone leaves it pending; people's re-link (default addMembership) activates", async () => {
    const { entry } = await identity.signupOutbox({ email });
    expect(entry?.kind).toBe("verify_email");
    await getAuth().api.verifyEmail({
      query: { token: new URL(entry!.url).searchParams.get("token")! },
    });
    expect(await tenants()).toEqual([]); // identity publishes email-verified; people decides
    // The hook's publish is only logged on failure; the hourly reconcile finds this row again.
    expect((await reconcilePendingMemberships()).republished).toBeGreaterThanOrEqual(1);
    const m = await identity.addMembership({ userId, tenantId, personas: ["family"] });
    expect(m.active).toBe(true);
    expect(await tenants()).toEqual([tenantId]);
  });
});
