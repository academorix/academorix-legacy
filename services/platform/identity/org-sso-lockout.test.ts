import { uuidv7 } from "@academorix/db";
import { APIError } from "encore.dev/api";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";
// Test-only: the window between tenancy's first lockout check and its commit, to stage a race.
import { setProfileAfterCommitForTests, setProfileSaveRaceForTests } from "../tenancy/realms";
import { db } from "./db";
import { setDomainChangeRaceForTests } from "./org-sso-lockout";
import { realmPolicyOf } from "./realm-policy";
import { DOMAIN_FAILURES, recheckDomains, verifyDomain } from "./sso";

/*
 * Owner lockout (CTO ruling, 28 Nov 2026; auth realm r2): turning "single sign-on required" on
 * (tenancy realms.ts saveProfile) and verifying or removing a domain while it is on (identity
 * sso.ts, org-sso-lockout.ts) are refused while any owner or admin of the organization would
 * become a guest. The refusal names them to an owner or admin (who may see the members) and says
 * what to do. The connection is inserted as configured and tested (a provider round trip is
 * sso.test.ts's), so the policy may require single sign-on.
 *
 * Auth realm r3: academy-level owners and admins count too; the domain check reads the policy
 * uncached; a domain change and "require single sign-on" racing each other never both land (each
 * checks again after its commit and undoes itself); the daily DNS re-check keeps a lapsed domain
 * verified with a warning while dropping it would lock someone out.
 */

async function person(label: string, domain: string) {
  const email = `${testSlug(label)}@${domain}`;
  const u = await identity.createUser({
    email,
    name: `${label} Nasser`,
    password: null,
    givenName: label,
    familyName: "Nasser",
    verified: true,
  });
  return {
    email,
    name: `${label} Nasser`,
    userId: u.userId,
    auth: authAs({ tenantID: null, userID: u.userId, name: label }),
  };
}

type Person = Awaited<ReturnType<typeof person>>;

/** An organization (made by `owner`'s academy) with a tested connection and these verified domains. */
async function organization(owner: Person, tag: string, verified: string[]) {
  const created = await tenancy.createAcademy(
    {
      idempotencyKey: idem(),
      name: `Academy ${tag}`,
      sports: ["football"],
      country: "AE",
      language: "en",
      slug: testSlug(tag),
    },
    { authData: owner.auth },
  );
  const [org] = (await tenancy.myOrganizations({ authData: owner.auth })).organizations;
  if (!org) throw new Error("the academy made no organization");
  const connectionId = uuidv7();
  await db.exec`
    INSERT INTO sso_connections (id, realm_kind, realm_id, protocol, label, status,
      last_test_at, last_test_passed, created_by, updated_by)
    VALUES (${connectionId}, 'organization', ${org.id}, 'oidc', 'Microsoft Entra ID', 'configured',
      now(), true, ${owner.userId}, ${owner.userId})`;
  for (const domain of verified)
    await db.exec`
      INSERT INTO sso_domains (id, connection_id, domain, verification_token, status, verified_at)
      VALUES (${uuidv7()}, ${connectionId}, ${domain}, ${`t-${domain}`}, 'verified', now())`;
  return { id: org.id, connectionId, tenantId: created.tenantId };
}

/** Give `who` the academy's admin role (an academy-level grant, not an organization role). */
async function academyAdmin(owner: Person, tenantId: string, who: Person) {
  const plain = authAs({ tenantID: tenantId, userID: owner.userId, name: "owner" });
  const root = await tenancy.rootScope({ authData: plain });
  const asOwner = authAs({
    tenantID: tenantId,
    userID: owner.userId,
    name: "owner",
    grants: [grant("owner", root.path)],
  });
  // Room for staff logins (Free has one).
  await tenancy.setAcademyPlan({ plan: "pro", source: "self_serve" }, { authData: asOwner });
  await identity.addMembership({
    userId: who.userId,
    tenantId,
    personas: [],
    requireVerified: false,
  });
  await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: who.userId, scopeId: root.id, role: "admin" },
    { authData: asOwner },
  );
}

const verifiedNow = async (domain: string) =>
  (
    await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM sso_domains WHERE domain = ${domain} AND status = 'verified'`
  )?.n ?? 0;

const policyRequired = async (orgId: string, by: Person) =>
  (await tenancy.getOrganizationSignIn({ id: orgId }, { authData: by.auth })).policy.sso.required;

const addMember = (orgId: string, by: Person, who: Person, role: "admin" | "viewer") =>
  tenancy.addOrganizationMember(
    { idempotencyKey: idem(), id: orgId, email: who.email, name: who.name, role, academyIds: null },
    { authData: by.auth },
  );

/** Turn "single sign-on required" on for the organization, as `by`. */
async function requireSso(orgId: string, by: Person) {
  const view = await tenancy.getOrganizationSignIn({ id: orgId }, { authData: by.auth });
  return tenancy.saveOrganizationSignIn(
    {
      idempotencyKey: idem(),
      id: orgId,
      revision: view.revision,
      policy: { ...view.policy, sso: { required: true, jit: true } },
      branding: view.branding,
    },
    { authData: by.auth },
  );
}

async function refusal(p: Promise<unknown>): Promise<{ code: string; message: string } | null> {
  try {
    await p;
    return null;
  } catch (e) {
    if (e instanceof APIError) return { code: e.code, message: e.message };
    throw e;
  }
}

describe("owner lockout: requiring single sign-on and changing domains", () => {
  const orgDomain = `${testSlug("lko")}.test`;
  const otherDomain = `${testSlug("lkx")}.test`;
  const outsideDomain = `${testSlug("lkg")}.test`;
  let owner: Person;
  let offDomainAdmin: Person;
  let secondAdmin: Person;
  let orgId: string;

  beforeAll(async () => {
    owner = await person("lkown", orgDomain);
    offDomainAdmin = await person("lkoff", outsideDomain);
    secondAdmin = await person("lksec", otherDomain);
    orgId = (await organization(owner, "lkacad", [orgDomain, otherDomain])).id;
    await addMember(orgId, owner, offDomainAdmin, "admin");
    await addMember(orgId, owner, secondAdmin, "admin");
  });

  it("refuses turning single sign-on on while an admin would become a guest, naming them", async () => {
    const r = await refusal(requireSso(orgId, owner));
    expect(r?.code).toBe("failed_precondition");
    expect(r?.message).toContain("Requiring single sign-on now would lock out 1 owner or admin");
    expect(r?.message).toContain(offDomainAdmin.name);
    expect(r?.message).not.toContain(secondAdmin.name);
    expect(r?.message).toContain("make them viewers");
  });

  it("allows it once that admin is a viewer", async () => {
    await tenancy.updateOrganizationMember(
      { idempotencyKey: idem(), id: orgId, userId: offDomainAdmin.userId, role: "viewer" },
      { authData: owner.auth },
    );
    const saved = await requireSso(orgId, owner);
    expect(saved.policy.sso.required).toBe(true);
  });

  it("refuses removing a verified domain that would make an admin a guest, and keeps it", async () => {
    const r = await refusal(
      identity.organizationSsoDomain(
        { id: orgId, action: "remove", domain: otherDomain },
        { authData: owner.auth },
      ),
    );
    expect(r?.code).toBe("failed_precondition");
    expect(r?.message).toContain("This domain change would lock out 1 owner or admin");
    expect(r?.message).toContain(secondAdmin.name);
    const left = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM sso_domains WHERE domain = ${otherDomain} AND status = 'verified'`;
    expect(left?.n).toBe(1);
  });
});

describe("owner lockout: verifying the first domain", () => {
  const ownerDomain = `${testSlug("lfo")}.test`;
  const adminDomain = `${testSlug("lfa")}.test`;

  it("refuses the first verified domain while it would make an admin a guest", async () => {
    const owner = await person("lfown", ownerDomain);
    const admin = await person("lfadm", adminDomain);
    const org = await organization(owner, "lfacad", []);
    await addMember(org.id, owner, admin, "admin");
    // No verified domain yet: nobody is a guest, so requiring single sign-on is allowed.
    expect((await requireSso(org.id, owner)).policy.sso.required).toBe(true);
    await db.exec`
      INSERT INTO sso_domains (id, connection_id, domain, verification_token)
      VALUES (${uuidv7()}, ${org.connectionId}, ${ownerDomain}, 'pending-token')`;
    const r = await refusal(
      verifyDomain(
        { kind: "organization", id: org.id },
        ownerDomain,
        async () => ["academorix-sso=pending-token"],
        owner.userId,
      ),
    );
    expect(r?.code).toBe("failed_precondition");
    expect(r?.message).toContain(admin.name);
    const row = await db.queryRow<{ status: string }>`
      SELECT status FROM sso_domains WHERE domain = ${ownerDomain}`;
    expect(row?.status).not.toBe("verified");
  });
});

describe("owner lockout counts academy-level owners and admins (r3)", () => {
  it("refuses requiring single sign-on while an academy admin would become a guest, then allows it", async () => {
    const ownerDomain = `${testSlug("lao")}.test`;
    const owner = await person("laown", ownerDomain);
    const staff = await person("lastf", `${testSlug("lag")}.test`);
    const org = await organization(owner, "laacad", [ownerDomain]);
    await academyAdmin(owner, org.tenantId, staff);
    const r = await refusal(requireSso(org.id, owner));
    expect(r?.code).toBe("failed_precondition");
    expect(r?.message).toContain("Requiring single sign-on now would lock out 1 owner or admin");
    expect(await policyRequired(org.id, owner)).toBe(false);
  });

  it("refuses removing the domain an academy admin depends on", async () => {
    const ownerDomain = `${testSlug("lbo")}.test`;
    const staffDomain = `${testSlug("lbs")}.test`;
    const owner = await person("lbown", ownerDomain);
    const staff = await person("lbstf", staffDomain);
    const org = await organization(owner, "lbacad", [ownerDomain, staffDomain]);
    await academyAdmin(owner, org.tenantId, staff);
    expect((await requireSso(org.id, owner)).policy.sso.required).toBe(true);
    const r = await refusal(
      identity.organizationSsoDomain(
        { id: org.id, action: "remove", domain: staffDomain },
        { authData: owner.auth },
      ),
    );
    expect(r?.code).toBe("failed_precondition");
    expect(r?.message).toContain("This domain change would lock out 1 owner or admin");
    expect(await verifiedNow(staffDomain)).toBe(1);
  });
});

describe("the domain check reads the policy uncached (r3)", () => {
  it("a removal right after single sign-on is required is refused, though the cache said no", async () => {
    const ownerDomain = `${testSlug("lco")}.test`;
    const adminDomain = `${testSlug("lca")}.test`;
    const owner = await person("lcown", ownerDomain);
    const admin = await person("lcadm", adminDomain);
    const org = await organization(owner, "lcacad", [ownerDomain, adminDomain]);
    await addMember(org.id, owner, admin, "admin");
    // Warm identity's 30-second cache with "not required".
    const cached = await realmPolicyOf("organization", org.id);
    expect(cached.sso.required).toBe(false);
    expect((await requireSso(org.id, owner)).policy.sso.required).toBe(true);
    const r = await refusal(
      identity.organizationSsoDomain(
        { id: org.id, action: "remove", domain: adminDomain },
        { authData: owner.auth },
      ),
    );
    expect(r?.code).toBe("failed_precondition");
    expect(r?.message).toContain(admin.name);
    expect(await verifiedNow(adminDomain)).toBe(1);
  });
});

describe("a domain change racing 'require single sign-on' never locks anyone out (r3)", () => {
  afterEach(() => {
    setDomainChangeRaceForTests(null);
    setProfileSaveRaceForTests(null);
    setProfileAfterCommitForTests(null);
  });

  it("single sign-on required inside a removal's window: the removal is undone and refused", async () => {
    const ownerDomain = `${testSlug("ldo")}.test`;
    const adminDomain = `${testSlug("lda")}.test`;
    const owner = await person("ldown", ownerDomain);
    const admin = await person("ldadm", adminDomain);
    const org = await organization(owner, "ldacad", [ownerDomain, adminDomain]);
    await addMember(org.id, owner, admin, "admin");
    let staged = false;
    // The removal's first check passed (not required yet); before it commits, single sign-on is
    // required, whose own check passes too (the domain is still verified).
    setDomainChangeRaceForTests(async () => {
      if (staged) return;
      staged = true;
      expect((await requireSso(org.id, owner)).policy.sso.required).toBe(true);
    });
    const r = await refusal(
      identity.organizationSsoDomain(
        { id: org.id, action: "remove", domain: adminDomain },
        { authData: owner.auth },
      ),
    );
    expect(staged).toBe(true);
    expect(r?.code).toBe("failed_precondition");
    expect(r?.message).toContain("This domain change would lock out 1 owner or admin");
    // Undone: the domain is back, verified, and single sign-on stays required.
    expect(await verifiedNow(adminDomain)).toBe(1);
    expect(await policyRequired(org.id, owner)).toBe(true);
  });

  it("a removal inside 'require single sign-on''s window: requiring it is undone and refused", async () => {
    const ownerDomain = `${testSlug("leo")}.test`;
    const adminDomain = `${testSlug("lea")}.test`;
    const owner = await person("leown", ownerDomain);
    const admin = await person("leadm", adminDomain);
    const org = await organization(owner, "leacad", [ownerDomain, adminDomain]);
    await addMember(org.id, owner, admin, "admin");
    let staged = false;
    // Requiring passed its first check (the admin's domain verified); before it commits, the domain
    // is removed by a change whose own check passed (not required yet).
    setProfileSaveRaceForTests(async () => {
      if (staged) return;
      staged = true;
      await identity.organizationSsoDomain(
        { id: org.id, action: "remove", domain: adminDomain },
        { authData: owner.auth },
      );
    });
    const r = await refusal(requireSso(org.id, owner));
    expect(staged).toBe(true);
    expect(r?.code).toBe("failed_precondition");
    expect(r?.message).toContain("Requiring single sign-on now would lock out 1 owner or admin");
    expect(await verifiedNow(adminDomain)).toBe(0);
    expect(await policyRequired(org.id, owner)).toBe(false);
  });

  it("someone saved the profile before the undo: their change stays, single sign-on goes", async () => {
    const ownerDomain = `${testSlug("lio")}.test`;
    const adminDomain = `${testSlug("lia")}.test`;
    const owner = await person("liown", ownerDomain);
    const admin = await person("liadm", adminDomain);
    const org = await organization(owner, "liacad", [ownerDomain, adminDomain]);
    await addMember(org.id, owner, admin, "admin");
    let removed = false;
    let savedSince = false;
    // The admin's domain goes inside the window (so the second check refuses), and a second save
    // lands after the commit, still requiring single sign-on (so it checked nothing itself).
    setProfileSaveRaceForTests(async () => {
      if (removed) return;
      removed = true;
      await identity.organizationSsoDomain(
        { id: org.id, action: "remove", domain: adminDomain },
        { authData: owner.auth },
      );
    });
    setProfileAfterCommitForTests(async () => {
      if (savedSince) return;
      savedSince = true;
      const view = await tenancy.getOrganizationSignIn({ id: org.id }, { authData: owner.auth });
      expect(view.policy.sso.required).toBe(true);
      await tenancy.saveOrganizationSignIn(
        {
          idempotencyKey: idem(),
          id: org.id,
          revision: view.revision,
          policy: { ...view.policy, stepUp: { ...view.policy.stepUp, minutes: 7 } },
          branding: view.branding,
        },
        { authData: owner.auth },
      );
    });
    const r = await refusal(requireSso(org.id, owner));
    expect(removed && savedSince).toBe(true);
    expect(r?.code).toBe("failed_precondition");
    const after = await tenancy.getOrganizationSignIn({ id: org.id }, { authData: owner.auth });
    expect(after.policy.sso.required).toBe(false);
    expect(after.policy.methods.required?.includes("sso") ?? false).toBe(false);
    expect(after.policy.stepUp.minutes).toBe(7);
  });
});

describe("the daily DNS re-check keeps a lapse that would lock someone out (r3, default 3)", () => {
  it("keeps it verified with a warning and tells; drops it once nobody depends on it", async () => {
    const ownerDomain = `${testSlug("lfo3")}.test`;
    const adminDomain = `${testSlug("lfa3")}.test`;
    const owner = await person("lgown", ownerDomain);
    const admin = await person("lgadm", adminDomain);
    const org = await organization(owner, "lgacad", [ownerDomain, adminDomain]);
    await addMember(org.id, owner, admin, "admin");
    expect((await requireSso(org.id, owner)).policy.sso.required).toBe(true);
    // The admin's domain has failed every check but the last; the owner's record still resolves.
    await db.exec`
      UPDATE sso_domains SET failed_checks = ${DOMAIN_FAILURES - 1} WHERE domain = ${adminDomain}`;
    const ownerToken = `academorix-sso=t-${ownerDomain}`;
    const lookup = async (name: string) =>
      name === `_academorix-sso.${ownerDomain}` ? [ownerToken] : [];
    const first = await recheckDomains(lookup, [org.connectionId]);
    expect(first).toEqual({ checked: 2, dropped: 0, kept: 1 });
    expect(await verifiedNow(adminDomain)).toBe(1);
    const view = await identity.getOrganizationSso({ id: org.id }, { authData: owner.auth });
    expect(view.connection?.domains.find((d) => d.domain === adminDomain)?.status).toBe(
      "lapsed_protected",
    );
    const events = await db.queryAll<{ domain: string; people: number }>`
      SELECT details->>'domain' AS domain, (details->>'people')::int AS people FROM security_events
      WHERE action = 'sso.domain.lapse_protected' AND realm_id = ${org.id}`;
    expect(events).toEqual([{ domain: adminDomain, people: 1 }]);
    // A human acts: the admin becomes a viewer. The next check drops the lapsed domain.
    await tenancy.updateOrganizationMember(
      { idempotencyKey: idem(), id: org.id, userId: admin.userId, role: "viewer" },
      { authData: owner.auth },
    );
    const second = await recheckDomains(lookup, [org.connectionId]);
    expect(second).toEqual({ checked: 2, dropped: 1, kept: 0 });
    expect(await verifiedNow(adminDomain)).toBe(0);
  });

  it("an organization that doesn't require single sign-on drops a lapsed domain as before", async () => {
    const ownerDomain = `${testSlug("lho")}.test`;
    const adminDomain = `${testSlug("lha")}.test`;
    const owner = await person("lhown", ownerDomain);
    const admin = await person("lhadm", adminDomain);
    const org = await organization(owner, "lhacad", [ownerDomain, adminDomain]);
    await addMember(org.id, owner, admin, "admin");
    await db.exec`
      UPDATE sso_domains SET failed_checks = ${DOMAIN_FAILURES - 1} WHERE domain = ${adminDomain}`;
    const out = await recheckDomains(
      async (name) =>
        name === `_academorix-sso.${ownerDomain}` ? [`academorix-sso=t-${ownerDomain}`] : [],
      [org.connectionId],
    );
    expect(out).toEqual({ checked: 2, dropped: 1, kept: 0 });
    expect(await verifiedNow(adminDomain)).toBe(0);
  });
});
