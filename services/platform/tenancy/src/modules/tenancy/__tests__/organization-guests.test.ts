import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { authAs, idem, testSlug } from "../../../../../service-kit/testing";
import { setOrgGuestDepsForTests } from "../actions/org-guests";

/*
 * Guests of an organization that requires single sign-on (owner decision, option A, FIG-88;
 * org-guests.ts): a guest (an address on none of the organization's verified single sign-on
 * domains) is a viewer only. Granting owner or admin is refused on every grant path (add a member,
 * change a member); an on-domain member may hold any role; a domain verified or removed
 * re-classifies the next grant. Whether the organization requires single sign-on and which domains
 * it verified are pinned (both need a tested provider connection and DNS: realms.test.ts and
 * identity sso.test.ts cover those).
 */

async function person(label: string, domain: string) {
  const email = `${testSlug(label)}@${domain}`;
  const u = await identity.createUser({
    email,
    name: `${label} Saleh`,
    password: null,
    givenName: label,
    familyName: "Saleh",
    verified: true,
  });
  return {
    email,
    userId: u.userId,
    auth: authAs({ tenantID: null, userID: u.userId, name: label }),
  };
}

describe("granting an organization role to a guest", () => {
  const orgDomain = `${testSlug("og")}.test`;
  const guestDomain = `${testSlug("gg")}.test`;
  let verified: string[] = [];
  let required = true;
  let owner: Awaited<ReturnType<typeof person>>;
  let orgId: string;

  const add = (who: { email: string }, role: "owner" | "admin" | "viewer") =>
    tenancy.addOrganizationMember(
      {
        idempotencyKey: idem(),
        id: orgId,
        email: who.email,
        name: "Saleh",
        role,
        academyIds: null,
      },
      { authData: owner.auth },
    );

  beforeAll(async () => {
    owner = await person("ogown", orgDomain);
    await tenancy.createAcademy(
      {
        idempotencyKey: idem(),
        name: "Academy og",
        sports: ["football"],
        country: "AE",
        language: "en",
        slug: testSlug("ogacad"),
      },
      { authData: owner.auth },
    );
    const [org] = (await tenancy.myOrganizations({ authData: owner.auth })).organizations;
    if (!org) throw new Error("the academy made no organization");
    orgId = org.id;
    verified = [orgDomain];
    setOrgGuestDepsForTests({
      ssoRequired: async (accountId) => required && accountId === orgId,
      verifiedDomains: async (accountId) => (accountId === orgId ? [...verified] : []),
    });
  });

  afterAll(() => setOrgGuestDepsForTests(null));

  it("refuses an off-domain guest offered admin or owner", async () => {
    // Admin: the guest rule (failed_precondition). Owner: the role is never given by an add, only by
    // an ownership transfer, so the member rule refuses first with permission_denied (ACA-2774,
    // 22e74d2e35 memberChangeProblem).
    const codes = { admin: "failed_precondition", owner: "permission_denied" } as const;
    for (const role of ["admin", "owner"] as const)
      await expect(add(await person(`gst${role}`, guestDomain), role)).rejects.toMatchObject({
        code: codes[role],
      });
  });

  it("lets an off-domain guest be a viewer, and refuses promoting them", async () => {
    const guest = await person("gstview", guestDomain);
    const r = await add(guest, "viewer");
    expect(r.member).toMatchObject({ userId: guest.userId, role: "viewer" });
    await expect(
      tenancy.updateOrganizationMember(
        { idempotencyKey: idem(), id: orgId, userId: guest.userId, role: "admin" },
        { authData: owner.auth },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("lets an on-domain member hold admin", async () => {
    const member = await person("ogadm", orgDomain);
    expect((await add(member, "admin")).member).toMatchObject({ role: "admin" });
  });

  it("re-classifies when the guest's domain is verified, and again when it is removed", async () => {
    const guest = await person("gstre", guestDomain);
    await add(guest, "viewer");
    verified = [orgDomain, guestDomain];
    const promoted = await tenancy.updateOrganizationMember(
      { idempotencyKey: idem(), id: orgId, userId: guest.userId, role: "admin" },
      { authData: owner.auth },
    );
    expect(promoted.member).toMatchObject({ role: "admin" });
    verified = [orgDomain];
    await expect(add(await person("gstre2", guestDomain), "admin")).rejects.toMatchObject({
      code: "failed_precondition",
    });
  });

  it("changes nothing while the organization does not require single sign-on", async () => {
    required = false;
    expect((await add(await person("gstopen", guestDomain), "admin")).member).toMatchObject({
      role: "admin",
    });
    required = true;
  });
});
