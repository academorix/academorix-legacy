import { errorCodeOf, type SignInPolicy } from "@academorix/domain";
import { toPublicId, uuidv7 } from "@academorix/db";
import { APIError } from "encore.dev/api";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../service-kit/testing";
import {
  academyGuestStatusOf,
  assertMoveMakesNoGuests,
  organizationRequiresSso,
  setOrgGuestDepsForTests,
  setSignInFloorForTests,
} from "../actions/org-guests";

/*
 * Tenancy's guest checks read "requires single sign-on" as identity enforces it (auth realm r4,
 * item 6; org-guests.ts `organizationRequiresSso`): the organization's saved policy held to the
 * Ops floor. With a floor that requires single sign-on and a saved policy that doesn't, the grant
 * check, the academy-guest reads and the move check all treat the organization as strict, as
 * identity's sign-in does. The floor is pinned (a platform setting would bind every organization
 * of the shared test database); the saved policy is the organization's real one. Its verified
 * domains are pinned (they need a tested provider connection and DNS, identity sso.test.ts's).
 *
 * The id lists are never sliced (auth realm r4, item 2): more people or academies than a guest
 * check reads is refused (`resource_exhausted`), never answered for the first ones only.
 */

async function person(label: string, domain: string) {
  const email = `${testSlug(label)}@${domain}`;
  const u = await identity.createUser({
    email,
    name: `${label} Haddad`,
    password: null,
    givenName: label,
    familyName: "Haddad",
    verified: true,
  });
  return {
    email,
    userId: u.userId,
    auth: authAs({ tenantID: null, userID: u.userId, name: label }),
  };
}

async function refusal(
  p: Promise<unknown>,
): Promise<{ code: string; typed: string | null; message: string } | null> {
  try {
    await p;
    return null;
  } catch (e) {
    if (e instanceof APIError)
      return { code: e.code, typed: errorCodeOf(e.details) ?? null, message: e.message };
    throw e;
  }
}

/** A floor that requires single sign-on (as `tightenToFloor` makes it), or one that adds nothing. */
const requiringFloor = async (policy: SignInPolicy): Promise<SignInPolicy> => ({
  ...policy,
  sso: { ...policy.sso, required: true },
});
const emptyFloor = async (policy: SignInPolicy): Promise<SignInPolicy> => policy;

describe("an Ops floor that requires single sign-on binds tenancy's guest checks", () => {
  const orgDomain = `${testSlug("flo")}.test`;
  const guestDomain = `${testSlug("flg")}.test`;
  let owner: Awaited<ReturnType<typeof person>>;
  let orgId: string;
  let tenantId: string;
  let rootScopeId: string;
  let asOwner: ReturnType<typeof authAs>;

  const addMember = (who: { email: string }, role: "admin" | "viewer") =>
    tenancy.addOrganizationMember(
      {
        idempotencyKey: idem(),
        id: orgId,
        email: who.email,
        name: "Haddad",
        role,
        academyIds: null,
      },
      { authData: owner.auth },
    );

  beforeAll(async () => {
    owner = await person("flown", orgDomain);
    const created = await tenancy.createAcademy(
      {
        idempotencyKey: idem(),
        name: "Academy floor",
        sports: ["football"],
        country: "AE",
        language: "en",
        slug: testSlug("flacad"),
      },
      { authData: owner.auth },
    );
    tenantId = created.tenantId;
    const [org] = (await tenancy.myOrganizations({ authData: owner.auth })).organizations;
    if (!org) throw new Error("the academy made no organization");
    orgId = org.id;
    const plain = authAs({ tenantID: tenantId, userID: owner.userId, name: "flown" });
    const root = await tenancy.rootScope({ authData: plain });
    rootScopeId = root.id;
    asOwner = authAs({
      tenantID: tenantId,
      userID: owner.userId,
      name: "flown",
      grants: [grant("owner", root.path)],
    });
    // Room for staff logins (Free has one).
    await tenancy.setAcademyPlan({ plan: "pro", source: "self_serve" }, { authData: asOwner });
    // The live "requires single sign-on" read (saved policy + floor); only the domains are pinned.
    setOrgGuestDepsForTests({
      ssoRequired: organizationRequiresSso,
      verifiedDomains: async (accountId) => (accountId === orgId ? [orgDomain] : []),
    });
  });

  afterEach(() => setSignInFloorForTests(null));
  afterAll(() => setOrgGuestDepsForTests(null));

  it("the saved policy alone doesn't require it, and the live floor adds nothing by default", async () => {
    expect(await organizationRequiresSso(orgId)).toBe(false);
    setSignInFloorForTests(emptyFloor);
    expect(await organizationRequiresSso(orgId)).toBe(false);
    setSignInFloorForTests(requiringFloor);
    expect(await organizationRequiresSso(orgId)).toBe(true);
  });

  it("grant time: a guest offered admin is refused under the floor, allowed without it", async () => {
    setSignInFloorForTests(requiringFloor);
    const guest = await person("flguest", guestDomain);
    const r = await refusal(addMember(guest, "admin"));
    expect(r?.code).toBe("failed_precondition");
    expect(r?.typed).toBe("tenancy_guest_cannot_hold_role");
    setSignInFloorForTests(emptyFloor);
    const other = await person("flfree", guestDomain);
    expect(await refusal(addMember(other, "admin"))).toBeNull();
  });

  it("academy guests: the floor makes an off-domain person a guest of the academy's organization", async () => {
    const guest = await person("flacg", guestDomain);
    const onDomain = await person("flacd", orgDomain);
    setSignInFloorForTests(emptyFloor);
    expect((await academyGuestStatusOf({ tenantId, userId: guest.userId })).guest).toBe(false);
    setSignInFloorForTests(requiringFloor);
    expect((await academyGuestStatusOf({ tenantId, userId: guest.userId })).guest).toBe(true);
    expect((await academyGuestStatusOf({ tenantId, userId: onDomain.userId })).guest).toBe(false);
    const { guests } = await tenancy.academyGuests({
      tenantId,
      userIds: [guest.userId, onDomain.userId],
    });
    expect(guests).toEqual([guest.userId]);
  });

  it("the move check: a guest academy admin is counted under the floor", async () => {
    const guest = await person("flmove", guestDomain);
    await identity.addMembership({
      userId: guest.userId,
      tenantId,
      personas: [],
      requireVerified: false,
    });
    setSignInFloorForTests(emptyFloor);
    await iam.createGrant(
      { idempotencyKey: idem(), subjectUserId: guest.userId, scopeId: rootScopeId, role: "admin" },
      { authData: asOwner },
    );
    // Without the floor the destination isn't strict: nothing to refuse.
    await assertMoveMakesNoGuests(tenantId, orgId, toPublicId("account", uuidv7()), "Floor Group");
    setSignInFloorForTests(requiringFloor);
    const r = await refusal(
      assertMoveMakesNoGuests(tenantId, orgId, toPublicId("account", uuidv7()), "Floor Group"),
    );
    expect(r?.code).toBe("failed_precondition");
    expect(r?.typed).toBe("tenancy_move_would_make_guests");
    expect(r?.message).toContain("Floor Group requires single sign-on");
  });

  it("a floor that can't be read refuses the check (never fails open)", async () => {
    setSignInFloorForTests(async () => {
      throw new Error("settings unavailable");
    });
    await expect(organizationRequiresSso(orgId)).rejects.toThrow("settings unavailable");
  });
});

describe("guest checks never slice their id lists (auth realm r4)", () => {
  it("refuses more than 5,000 people and more than 500 academies", async () => {
    const owner = await person("flcap", `${testSlug("flc")}.test`);
    const created = await tenancy.createAcademy(
      {
        idempotencyKey: idem(),
        name: "Academy caps",
        sports: ["football"],
        country: "AE",
        language: "en",
        slug: testSlug("flcapacad"),
      },
      { authData: owner.auth },
    );
    const users = Array.from({ length: 5001 }, () => toPublicId("user", uuidv7()));
    const people = await refusal(
      tenancy.academyGuests({ tenantId: created.tenantId, userIds: users }),
    );
    expect(people?.code).toBe("resource_exhausted");
    expect(people?.typed).toBe("tenancy_guest_check_too_many");
    const tenants = Array.from({ length: 501 }, () => toPublicId("tenant", uuidv7()));
    const academies = await refusal(tenancy.academyOrganizations({ tenantIds: tenants }));
    expect(academies?.code).toBe("resource_exhausted");
    expect(academies?.typed).toBe("tenancy_guest_check_too_many");
  });
});
