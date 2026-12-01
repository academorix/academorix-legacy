import { uuidv7 } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../../platform/service-kit/testing";
// Test-only: the window between tenancy's first lockout check and its commit, to stage a race.
import {
  setProfileAfterCommitForTests,
  setProfileSaveRaceForTests,
} from "../../../../../../platform/tenancy/src/modules/tenancy/actions/realms.action";
import { db } from "../../../database/database";
import { assertDomainChangeHeld, setDomainChangeRaceForTests } from "../actions/org-sso-lockout";
import { realmPolicyOf } from "../services/realm-policy.service";
import { scimForTests } from "../actions/scim.action";
import {
  DOMAIN_FAILURES,
  type ConnectionRow,
  type DomainRow,
  fixConn,
  recheckDomains,
  restoreRemovedDomains,
  settleClaims,
  verifyDomain,
} from "../../sso/actions/sso.action";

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
 *
 * Auth realm r4: the organization's last verified domain locks out every owner and admin when it
 * goes (its lapse is kept, its removal refused); a kept lapse grants no joins (no just-in-time or
 * SCIM account, no group making a newcomer a member) until the domain is proved again, warns daily
 * and alerts Ops high after 14 days; an undo that fails surfaces a typed error with the lockout's
 * words, never nothing.
 *
 * Auth realm r5: single sign-on can't be required before the organization has a verified domain
 * (`tenancy_sso_required_needs_verified_domain`), and a kept lapse links no new provider subject:
 * only a subject already linked to the connection signs in, never an address matched by email.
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

async function refusal(
  p: Promise<unknown>,
): Promise<{ code: string; message: string; typed: string | null } | null> {
  try {
    await p;
    return null;
  } catch (e) {
    if (e instanceof APIError)
      return { code: e.code, message: e.message, typed: errorCodeOf(e.details) ?? null };
    throw e;
  }
}

/** The organization's connection row, as single sign-on settles claims with it. */
async function connectionRow(connectionId: string): Promise<ConnectionRow> {
  const row = fixConn(
    await db.queryRow<ConnectionRow>`SELECT * FROM sso_connections WHERE id = ${connectionId}`,
  );
  if (!row) throw new Error("no connection");
  return row;
}

/** Let the domain fail its checks until the daily re-check keeps it (lapsed_protected). */
async function lapse(connectionId: string, domain: string) {
  await db.exec`
    UPDATE sso_domains SET failed_checks = ${DOMAIN_FAILURES - 1} WHERE domain = ${domain}`;
  return recheckDomains(async () => [], [connectionId]);
}

const statusOf = async (orgId: string, by: Person, domain: string) =>
  (
    await identity.getOrganizationSso({ id: orgId }, { authData: by.auth })
  ).connection?.domains.find((d) => d.domain === domain)?.status;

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
    const org = await organization(owner, "lfacad", [ownerDomain]);
    expect((await requireSso(org.id, owner)).policy.sso.required).toBe(true);
    // A requirement left with no verified domain (saved before r5; tenancy now refuses saving
    // one): the row goes straight from the table. Nobody is a guest then, so the admin joins.
    await db.exec`DELETE FROM sso_domains WHERE connection_id = ${org.connectionId}`;
    await addMember(org.id, owner, admin, "admin");
    await db.exec`
      INSERT INTO sso_domains (id, connection_id, domain, verification_token)
      VALUES (${uuidv7()}, ${org.connectionId}, ${ownerDomain}, 'pending-token')`;
    const r = await refusal(
      verifyDomain(
        { kind: "organization", id: org.id },
        ownerDomain,
        owner.userId,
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

describe("requiring single sign-on needs a verified domain (CTO ruling, r5)", () => {
  it("is refused with a connected, tested provider and no verified domain, then allowed", async () => {
    const domain = `${testSlug("lvo")}.test`;
    const owner = await person("lvown", domain);
    // Connected and tested, no domain yet.
    const org = await organization(owner, "lvacad", []);
    const r = await refusal(requireSso(org.id, owner));
    expect(r?.code).toBe("failed_precondition");
    expect(r?.typed).toBe("tenancy_sso_required_needs_verified_domain");
    expect(r?.message).toContain("Verify at least one domain before requiring single sign-on");
    expect(await policyRequired(org.id, owner)).toBe(false);
    // The owner's domain is proved: requiring it is allowed.
    await db.exec`
      INSERT INTO sso_domains (id, connection_id, domain, verification_token)
      VALUES (${uuidv7()}, ${org.connectionId}, ${domain}, 'lv-token')`;
    await verifyDomain(
      { kind: "organization", id: org.id },
      domain,
      owner.userId,
      async () => ["academorix-sso=lv-token"],
      owner.userId,
    );
    expect(await verifiedNow(domain)).toBe(1);
    expect((await requireSso(org.id, owner)).policy.sso.required).toBe(true);
  });

  it("a removal of the only domain inside the save's window undoes requiring it", async () => {
    const domain = `${testSlug("lwo")}.test`;
    const owner = await person("lwown", domain);
    const org = await organization(owner, "lwacad", [domain]);
    let staged = false;
    // The save passed its first check; before it commits, the only domain goes (not required yet,
    // so the removal's own check passes). The after-commit check finds no verified domain.
    setProfileSaveRaceForTests(async () => {
      if (staged) return;
      staged = true;
      await identity.organizationSsoDomain(
        { id: org.id, action: "remove", domain },
        { authData: owner.auth },
      );
    });
    try {
      const r = await refusal(requireSso(org.id, owner));
      expect(staged).toBe(true);
      expect(r?.code).toBe("failed_precondition");
      expect(r?.typed).toBe("tenancy_sso_required_needs_verified_domain");
      expect(await verifiedNow(domain)).toBe(0);
      expect(await policyRequired(org.id, owner)).toBe(false);
    } finally {
      setProfileSaveRaceForTests(null);
    }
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

describe("the organization's last verified domain (auth realm r4)", () => {
  it("a lapse of its only domain stays lapsed_protected while single sign-on is required", async () => {
    const domain = `${testSlug("lmo")}.test`;
    const owner = await person("lmown", domain);
    const admin = await person("lmadm", domain);
    const org = await organization(owner, "lmacad", [domain]);
    await addMember(org.id, owner, admin, "admin");
    expect((await requireSso(org.id, owner)).policy.sso.required).toBe(true);
    expect(await lapse(org.connectionId, domain)).toEqual({ checked: 1, dropped: 0, kept: 1 });
    expect(await verifiedNow(domain)).toBe(1);
    expect(await statusOf(org.id, owner, domain)).toBe("lapsed_protected");
    // Every owner and admin counts: dropping it would lock out both.
    const events = await db.queryAll<{ people: number }>`
      SELECT (details->>'people')::int AS people FROM security_events
      WHERE action = 'sso.domain.lapse_protected' AND realm_id = ${org.id}`;
    expect(events).toEqual([{ people: 2 }]);
    // The next day's check keeps it again; it is never dropped on its own.
    expect(await recheckDomains(async () => [], [org.connectionId])).toEqual({
      checked: 1,
      dropped: 0,
      kept: 1,
    });
    expect(await verifiedNow(domain)).toBe(1);
  });

  it("removing its only domain is refused, naming every owner and admin, and it stays verified", async () => {
    const domain = `${testSlug("lno")}.test`;
    const owner = await person("lnown", domain);
    const admin = await person("lnadm", domain);
    const org = await organization(owner, "lnacad", [domain]);
    await addMember(org.id, owner, admin, "admin");
    expect((await requireSso(org.id, owner)).policy.sso.required).toBe(true);
    const r = await refusal(
      identity.organizationSsoDomain(
        { id: org.id, action: "remove", domain },
        { authData: owner.auth },
      ),
    );
    expect(r?.code).toBe("failed_precondition");
    expect(r?.typed).toBe("identity_sso_domain_would_lock_out_owners");
    expect(r?.message).toContain("would leave no verified domain while single sign-on is required");
    expect(r?.message).toContain("would lock out 2 owners or admins");
    expect(r?.message).toContain(owner.name);
    expect(r?.message).toContain(admin.name);
    expect(await verifiedNow(domain)).toBe(1);
  });

  it("without single sign-on required the only domain may go", async () => {
    const domain = `${testSlug("lpo")}.test`;
    const owner = await person("lpown", domain);
    const org = await organization(owner, "lpacad", [domain]);
    await identity.organizationSsoDomain(
      { id: org.id, action: "remove", domain },
      { authData: owner.auth },
    );
    expect(await verifiedNow(domain)).toBe(0);
  });
});

describe("a lapsed_protected domain keeps only the lockout protection (CTO ruling, r4)", () => {
  const domain = `${testSlug("lqo")}.test`;
  let owner: Person;
  let org: Awaited<ReturnType<typeof organization>>;

  const claims = (subject: string, email: string, groups: string[]) => ({
    subject,
    email,
    name: "Lapse Test",
    groups,
    mfa: false,
  });

  let admin: Person;

  const linkedTo = async (userId: string) =>
    (
      await db.queryRow<{ n: number }>`
        SELECT count(*)::int AS n FROM sso_identities
        WHERE connection_id = ${org.connectionId} AND user_id = ${userId}`
    )?.n ?? 0;

  beforeAll(async () => {
    owner = await person("lqown", domain);
    admin = await person("lqadm", domain);
    org = await organization(owner, "lqacad", [domain]);
    await addMember(org.id, owner, admin, "admin");
    // Just-in-time accounts on, and a directory group that makes a newcomer a viewer.
    await db.exec`UPDATE sso_connections SET jit = true WHERE id = ${org.connectionId}`;
    await db.exec`
      INSERT INTO sso_group_roles (connection_id, group_name, role, reach, position)
      VALUES (${org.connectionId}, 'Staff', 'viewer', '{}'::jsonb, 0)`;
    // The owner signs in through the provider once before the lapse (their subject is linked);
    // the admin never does.
    const first = await settleClaims(
      await connectionRow(org.connectionId),
      claims("lq-owner", owner.email, []),
    );
    if (!first.ok || first.userId !== owner.userId)
      throw new Error("the owner's first single sign-on was refused");
    await requireSso(org.id, owner);
    await lapse(org.connectionId, domain);
  });

  it("is kept lapsed_protected (single sign-on required, its only domain)", async () => {
    expect(await policyRequired(org.id, owner)).toBe(true);
    expect(await statusOf(org.id, owner, domain)).toBe("lapsed_protected");
    expect(await verifiedNow(domain)).toBe(1);
  });

  it("makes no just-in-time account through it", async () => {
    const email = `${testSlug("lqnew")}@${domain}`;
    expect(
      await settleClaims(await connectionRow(org.connectionId), claims("lq-new", email, ["Staff"])),
    ).toEqual({ ok: false, reason: "not_allowed" });
    expect(await db.queryRow`SELECT id FROM "user" WHERE email = ${email}`).toBeNull();
  });

  it("lets no group make someone outside the organization a member (no auto-join)", async () => {
    const outsider = await person("lqout", domain);
    expect(
      await settleClaims(
        await connectionRow(org.connectionId),
        claims("lq-out", outsider.email, ["Staff"]),
      ),
    ).toEqual({ ok: false, reason: "not_allowed" });
    expect(
      (await tenancy.organizationRoleOf({ accountId: org.id, userId: outsider.userId })).role,
    ).toBeNull();
    const linked = await db.queryRow`
      SELECT 1 AS x FROM sso_identities
      WHERE connection_id = ${org.connectionId} AND user_id = ${outsider.userId}`;
    expect(linked).toBeNull();
  });

  it("provisions no account through SCIM", async () => {
    const { token } = await identity.organizationScim(
      { id: org.id, enabled: true },
      { authData: owner.auth },
    );
    const conn = await scimForTests.connectionOfToken(`Bearer ${token}`);
    if (!conn) throw new Error("no SCIM connection");
    await expect(
      scimForTests.createUserFrom(conn, { userName: `${testSlug("lqscim")}@${domain}` }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("links no new provider subject to an existing admin (the r4 verifier's takeover, r5)", async () => {
    const before = await db.queryRow<{ verified: boolean }>`
      SELECT "emailVerified" AS verified FROM "user" WHERE email = ${admin.email}`;
    expect(
      await settleClaims(
        await connectionRow(org.connectionId),
        claims("buyer-new-subject", admin.email, []),
      ),
    ).toEqual({ ok: false, reason: "not_allowed" });
    expect(await linkedTo(admin.userId)).toBe(0);
    // The account is left as it was (no takeover).
    const after = await db.queryRow<{ verified: boolean }>`
      SELECT "emailVerified" AS verified FROM "user" WHERE email = ${admin.email}`;
    expect(after).toEqual(before);
    // Nor through a group mapping, nor to the owner's address under a subject not yet linked.
    expect(
      await settleClaims(
        await connectionRow(org.connectionId),
        claims("buyer-new-subject", owner.email, ["Staff"]),
      ),
    ).toEqual({ ok: false, reason: "not_allowed" });
    expect(await linkedTo(owner.userId)).toBe(1);
  });

  it("refuses an owner or admin who never used single sign-on (break-glass instead)", async () => {
    expect(
      await settleClaims(
        await connectionRow(org.connectionId),
        claims("lq-admin", admin.email, []),
      ),
    ).toEqual({ ok: false, reason: "not_allowed" });
    expect(await linkedTo(admin.userId)).toBe(0);
  });

  it("still signs in a member's already-linked subject (the lockout protection)", async () => {
    expect(
      await settleClaims(
        await connectionRow(org.connectionId),
        claims("lq-owner", owner.email, []),
      ),
    ).toMatchObject({ ok: true, userId: owner.userId });
    expect(await linkedTo(owner.userId)).toBe(1);
  });

  it("re-verification clears the state, and the domain grants joins again", async () => {
    await verifyDomain(
      { kind: "organization", id: org.id },
      domain,
      owner.userId,
      async () => [`academorix-sso=t-${domain}`],
      owner.userId,
    );
    expect(await statusOf(org.id, owner, domain)).toBe("verified");
    const row = await db.queryRow<{ failed_checks: number; lapse_protected_at: Date | null }>`
      SELECT failed_checks, lapse_protected_at FROM sso_domains WHERE domain = ${domain}`;
    expect(row).toEqual({ failed_checks: 0, lapse_protected_at: null });
    const out = await settleClaims(
      await connectionRow(org.connectionId),
      claims("lq-later", `${testSlug("lqlater")}@${domain}`, ["Staff"]),
    );
    expect(out.ok).toBe(true);
    // Normal linking is back: the admin's first provider sign-in links their subject.
    expect(
      await settleClaims(
        await connectionRow(org.connectionId),
        claims("lq-admin", admin.email, []),
      ),
    ).toMatchObject({ ok: true, userId: admin.userId });
    expect(await linkedTo(admin.userId)).toBe(1);
  });
});

describe("a kept lapse warns daily and alerts Ops high after 14 days (CTO ruling, r4)", () => {
  it("records when it began, and escalates once it has lasted 14 days", async () => {
    const domain = `${testSlug("lro")}.test`;
    const owner = await person("lrown", domain);
    const org = await organization(owner, "lracad", [domain]);
    expect((await requireSso(org.id, owner)).policy.sso.required).toBe(true);
    expect(await lapse(org.connectionId, domain)).toEqual({ checked: 1, dropped: 0, kept: 1 });
    const began = await db.queryRow<{ at: Date | null }>`
      SELECT lapse_protected_at AS at FROM sso_domains WHERE domain = ${domain}`;
    expect(began?.at).toBeInstanceOf(Date);
    const escalations = () =>
      db.queryAll<{ days: number }>`
        SELECT (details->>'days')::int AS days FROM security_events
        WHERE action = 'sso.domain.lapse_escalated' AND realm_id = ${org.id}`;
    expect(await escalations()).toEqual([]);
    await db.exec`
      UPDATE sso_domains SET lapse_protected_at = now() - interval '15 days' WHERE domain = ${domain}`;
    await recheckDomains(async () => [], [org.connectionId]);
    const escalated = await escalations();
    expect(escalated).toHaveLength(1);
    expect(escalated[0]?.days).toBeGreaterThanOrEqual(14);
    // Still never removed automatically.
    expect(await verifiedNow(domain)).toBe(1);
  });
});

describe("an undo that fails never loses the lockout (r4)", () => {
  it("an undo that throws surfaces a typed error carrying the lockout's words", async () => {
    const ownerDomain = `${testSlug("lso")}.test`;
    const adminDomain = `${testSlug("lsa")}.test`;
    const owner = await person("lsown", ownerDomain);
    const admin = await person("lsadm", adminDomain);
    const org = await organization(owner, "lsacad", [ownerDomain, adminDomain]);
    await addMember(org.id, owner, admin, "admin");
    expect((await requireSso(org.id, owner)).policy.sso.required).toBe(true);
    const r = await refusal(
      assertDomainChangeHeld(
        { kind: "organization", id: org.id },
        [ownerDomain, adminDomain],
        async () => [ownerDomain],
        owner.userId,
        async () => {
          throw new Error("the database went away");
        },
        adminDomain,
      ),
    );
    expect(r?.code).toBe("aborted");
    expect(r?.typed).toBe("identity_sso_domain_undo_failed");
    expect(r?.message).toContain("This domain change would lock out 1 owner or admin");
    expect(r?.message).toContain("Academorix operations were alerted");
  });

  it("a removal's undo after another organization took the domain refuses, never nothing", async () => {
    const ownerDomain = `${testSlug("lto")}.test`;
    const adminDomain = `${testSlug("lta")}.test`;
    const owner = await person("ltown", ownerDomain);
    const admin = await person("ltadm", adminDomain);
    const org = await organization(owner, "ltacad", [ownerDomain, adminDomain]);
    await addMember(org.id, owner, admin, "admin");
    expect((await requireSso(org.id, owner)).policy.sso.required).toBe(true);
    // The removal committed; inside the window another organization verifies the domain.
    const removed = await db.queryAll<DomainRow>`
      DELETE FROM sso_domains WHERE connection_id = ${org.connectionId} AND domain = ${adminDomain}
      RETURNING id, connection_id, domain, verification_token, status, verified_at, failed_checks,
        last_checked_at, lapse_protected_at`;
    const other = await person("ltoth", `${testSlug("ltx")}.test`);
    const otherOrg = await organization(other, "ltother", []);
    await db.exec`
      INSERT INTO sso_domains (id, connection_id, domain, verification_token, status, verified_at)
      VALUES (${uuidv7()}, ${otherOrg.connectionId}, ${adminDomain}, 'taken', 'verified', now())`;
    await expect(restoreRemovedDomains(removed)).rejects.toThrow("domain taken during undo");
    const r = await refusal(
      assertDomainChangeHeld(
        { kind: "organization", id: org.id },
        [ownerDomain, adminDomain],
        async () => [ownerDomain],
        owner.userId,
        () => restoreRemovedDomains(removed),
        adminDomain,
      ),
    );
    expect(r?.code).toBe("aborted");
    expect(r?.typed).toBe("identity_sso_domain_undo_taken");
    expect(r?.message).toContain("This domain change would lock out 1 owner or admin");
    expect(r?.message).toContain("Another organization verified the domain meanwhile");
  });

  it("a removal's undo puts the row back when nobody took it", async () => {
    const ownerDomain = `${testSlug("luo")}.test`;
    const owner = await person("luown", ownerDomain);
    const org = await organization(owner, "luacad", [ownerDomain]);
    const removed = await db.queryAll<DomainRow>`
      DELETE FROM sso_domains WHERE connection_id = ${org.connectionId} AND domain = ${ownerDomain}
      RETURNING id, connection_id, domain, verification_token, status, verified_at, failed_checks,
        last_checked_at, lapse_protected_at`;
    await restoreRemovedDomains(removed);
    // Twice is fine: the row is already back.
    await restoreRemovedDomains(removed);
    expect(await verifiedNow(ownerDomain)).toBe(1);
  });
});
