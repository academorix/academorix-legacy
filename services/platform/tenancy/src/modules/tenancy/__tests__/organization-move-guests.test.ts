import { fromPublicId, toPublicId, withGlobal } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../service-kit/testing";
import { setOrgGuestDepsForTests } from "../actions/org-guests";
import { getOrm } from "../../../database/orm";

/*
 * Moving an academy into an organization that requires single sign-on (auth realm r3; CTO default
 * 5, pending confirmation; org-guests.ts `assertMoveMakesNoGuests`): the academy's grants come along,
 * so the move is refused while anyone holding an owner, admin or settings-managing grant there
 * would be the destination's guest, counted, never named. The grants the old organization
 * materialised are revoked by the move, so they don't count. Whether the destination requires
 * single sign-on and which domains it verified are pinned (a tested provider connection and DNS
 * are realms.test.ts's and identity sso.test.ts's).
 */

async function person(label: string, domain: string) {
  const email = `${testSlug(label)}@${domain}`;
  const u = await identity.createUser({
    email,
    name: `${label} Karim`,
    password: null,
    givenName: label,
    familyName: "Karim",
    verified: true,
  });
  return {
    email,
    userId: u.userId,
    auth: authAs({ tenantID: null, userID: u.userId, name: label }),
  };
}

const academy = (slug: string) => ({
  idempotencyKey: idem(),
  name: `Academy ${slug}`,
  sports: ["football"],
  country: "AE",
  language: "en",
  slug,
});

/** The organization (`acc_…`) an academy belongs to now. */
async function organizationOf(tenantId: string): Promise<string | null> {
  const [row] = await withGlobal(await getOrm(), (em) =>
    em.execute<{ account_id: string }[]>(
      `SELECT account_id::text AS account_id FROM tenants WHERE id = ?::uuid`,
      [fromPublicId("tenant", tenantId)],
    ),
  );
  return row ? toPublicId("account", row.account_id) : null;
}

async function refusal(p: Promise<unknown>): Promise<{ code: string; message: string } | null> {
  try {
    await p;
    return null;
  } catch (e) {
    if (e instanceof Error && "code" in e && typeof e.code === "string")
      return { code: e.code, message: e.message };
    throw e;
  }
}

describe("moving an academy into a strict organization", () => {
  const orgDomain = `${testSlug("mvo")}.test`;
  const guestDomain = `${testSlug("mvg")}.test`;
  let owner: Awaited<ReturnType<typeof person>>;
  let destination: string;
  let academies = 0;

  /**
   * An academy in its own organization, of `owner`, with an owner's AuthData in it. The first is the
   * owner's sign-up, the others "a separate organization" (three a day per person in all).
   */
  async function standalone(tag: string) {
    const made =
      academies++ === 0
        ? await tenancy.createAcademy(academy(testSlug(tag)), { authData: owner.auth })
        : await tenancy.createStandaloneAcademy(academy(testSlug(tag)), { authData: owner.auth });
    const from = await organizationOf(made.tenantId);
    if (!from) throw new Error("the academy has no organization");
    const plain = authAs({ tenantID: made.tenantId, userID: owner.userId, name: "owner" });
    const root = await tenancy.rootScope({ authData: plain });
    const asOwner = authAs({
      tenantID: made.tenantId,
      userID: owner.userId,
      name: "owner",
      grants: [grant("owner", root.path)],
    });
    await tenancy.setAcademyPlan({ plan: "pro", source: "self_serve" }, { authData: asOwner });
    return { tenantId: made.tenantId, from, rootScopeId: root.id, asOwner };
  }

  const move = (tenantId: string) =>
    tenancy.moveAcademyToOrganization(
      { idempotencyKey: idem(), id: destination, tenantId },
      { authData: owner.auth },
    );

  beforeAll(async () => {
    owner = await person("mvown", orgDomain);
    // The destination: an organization with no academy yet (its own daily limit).
    destination = (
      await tenancy.createOrganization(
        { idempotencyKey: idem(), name: "Strict Sports Group" },
        { authData: owner.auth },
      )
    ).id;
    setOrgGuestDepsForTests({
      ssoRequired: async (accountId) => accountId === destination,
      verifiedDomains: async (accountId) => (accountId === destination ? [orgDomain] : []),
    });
  });

  afterAll(() => setOrgGuestDepsForTests(null));

  it("refuses while an off-domain academy admin would arrive as a guest, counting them", async () => {
    const a = await standalone("mva");
    const guest = await person("mvguest", guestDomain);
    await identity.addMembership({
      userId: guest.userId,
      tenantId: a.tenantId,
      personas: [],
      requireVerified: false,
    });
    await iam.createGrant(
      {
        idempotencyKey: idem(),
        subjectUserId: guest.userId,
        scopeId: a.rootScopeId,
        role: "admin",
      },
      { authData: a.asOwner },
    );
    const r = await refusal(move(a.tenantId));
    expect(r?.code).toBe("failed_precondition");
    expect(r?.message).toContain("1 person holding an owner, admin or settings-managing role");
    expect(r?.message).not.toContain(guest.email);
    expect(r?.message).not.toContain("mvguest");
    // Nothing moved.
    expect(await organizationOf(a.tenantId)).toBe(a.from);
  });

  it("moves when the academy's privileged holders are on the destination's domains", async () => {
    const b = await standalone("mvb");
    const insider = await person("mvin", orgDomain);
    await identity.addMembership({
      userId: insider.userId,
      tenantId: b.tenantId,
      personas: [],
      requireVerified: false,
    });
    await iam.createGrant(
      {
        idempotencyKey: idem(),
        subjectUserId: insider.userId,
        scopeId: b.rootScopeId,
        role: "admin",
      },
      { authData: b.asOwner },
    );
    // An off-domain coach is no privileged holder: never counted.
    const coach = await person("mvcoach", guestDomain);
    await identity.addMembership({
      userId: coach.userId,
      tenantId: b.tenantId,
      personas: [],
      requireVerified: false,
    });
    await iam.createGrant(
      {
        idempotencyKey: idem(),
        subjectUserId: coach.userId,
        scopeId: b.rootScopeId,
        role: "coach",
      },
      { authData: b.asOwner },
    );
    expect(await refusal(move(b.tenantId))).toBeNull();
    expect(await organizationOf(b.tenantId)).toBe(destination);
  });

  it("the old organization's own grants don't count: the move revokes them", async () => {
    const c = await standalone("mvc");
    // An off-domain admin of the OLD organization: their academy grant is the organization's
    // (materialised), and the move takes it away.
    const oldAdmin = await person("mvold", guestDomain);
    await tenancy.addOrganizationMember(
      {
        idempotencyKey: idem(),
        id: c.from,
        email: oldAdmin.email,
        name: "Old Admin",
        role: "admin",
        academyIds: null,
      },
      { authData: owner.auth },
    );
    const { holders } = await iam.academyPrivilegedHolders({ tenantIds: [c.tenantId] });
    expect(holders).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ userId: oldAdmin.userId, originAccountId: c.from }),
      ]),
    );
    expect(await refusal(move(c.tenantId))).toBeNull();
  });
});
