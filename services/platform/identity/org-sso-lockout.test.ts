import { uuidv7 } from "@academorix/db";
import { APIError } from "encore.dev/api";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { authAs, idem, testSlug } from "../../lib/testing";
import { db } from "./db";
import { verifyDomain } from "./sso";

/*
 * Owner lockout (CTO ruling, 28 Nov 2026; auth realm r2): turning "single sign-on required" on
 * (tenancy realms.ts saveProfile) and verifying or removing a domain while it is on (identity
 * sso.ts, org-sso-lockout.ts) are refused while any owner or admin of the organization would
 * become a guest. The refusal names them to an owner or admin (who may see the members) and says
 * what to do. The connection is inserted as configured and tested (a provider round trip is
 * sso.test.ts's), so the policy may require single sign-on.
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
  await tenancy.createAcademy(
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
  return { id: org.id, connectionId };
}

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
