import { emptySite, upgradeSite } from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { randomUUID } from "node:crypto";
import { promises as dns } from "node:dns";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { accounts as identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import { getOrm as marketingOrm } from "../../../../../../../academorix/comms/marketing/src/database/orm";
import { rootPathOf } from "../services/org-access.service";
import { getOrm } from "../../../database/orm";

/*
 * The organization website-hub writes declare a real organization permission (BL 2.12, ADR 0030):
 * saveOrgSiteHub, setOrgHubDomainMain and verifyOrgHubDomain open with the organization guard
 * (org-guard.ts `requireOrgPermission(id, "rename")`, the catalogue's `org:rename`). Isolation
 * (security-tenancy-isolation-test pattern), per write:
 *   - another organization's owner is refused with not_found (no existence leak), also when their
 *     request names one of this organization's academies as its tenant;
 *   - an academy-only admin (a grant inside the academy, no organization role) is refused
 *     (not_found: not a member of the organization);
 *   - an organization viewer is refused (permission_denied: the role may not `rename`);
 *   - an organization admin without reach over the academy concerned is refused (the hub's domain
 *     rows live in its first academy; listing an academy outside the reach is refused);
 *   - the owner, and an admin who reaches every academy, succeed;
 *   - organization and tenant ids the client adds to the body, or sends as its tenant, are
 *     ignored: the write lands on the organization in the path, decided by the caller's own
 *     membership, and never on another organization.
 * Accounts are made verified by identity.createUser; no credential or secret is involved. DNS is
 * stubbed for the manual domain check (no lookup leaves the test).
 */

const code = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : String(e);
  }
};

function only<T>(list: readonly T[], what: string): T {
  const [x] = list;
  if (x === undefined || list.length !== 1) throw new Error(`expected one ${what}`);
  return x;
}

async function person(label: string) {
  const email = `${testSlug(label)}@example.test`;
  const u = await identity.createUser({
    email,
    name: `${label} Haddad`,
    password: null,
    givenName: label,
    familyName: "Haddad",
    verified: true,
  });
  return {
    userId: u.userId,
    email,
    auth: authAs({ tenantID: null, userID: u.userId, name: label }),
  };
}

const academy = (slug: string, name: string) => ({
  idempotencyKey: idem(),
  name,
  sports: ["football"],
  country: "AE",
  language: "en",
  slug,
});

/** A plain published v2 site (marketing's table, as a publish leaves it). */
async function publish(tenantId: string) {
  const doc = upgradeSite(emptySite("Academy"));
  await withTenant(await marketingOrm(), { tenantID: tenantId }, (em) =>
    em.execute(
      `INSERT INTO site_documents (tenant_id, draft, published, version, updated_by, updated_at,
                                   published_at, published_renderer)
       VALUES (?::uuid, ?::jsonb, ?::jsonb, 1, ?::uuid, now(), now(), 'v2')
       ON CONFLICT (tenant_id) DO UPDATE SET published = EXCLUDED.published`,
      [fromPublicId("tenant", tenantId), JSON.stringify(doc), JSON.stringify(doc), randomUUID()],
    ),
  );
}

/** Out of the free trial (own domains open once a plan is chosen): no plan record here. */
async function noTrial(tenantId: string) {
  await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute(`DELETE FROM tenant_plans WHERE tenant_id = ?::uuid`, [
      fromPublicId("tenant", tenantId),
    ]),
  );
}

type Person = Awaited<ReturnType<typeof person>>;

describe("organization website-hub writes need the organization permission", () => {
  let owner: Person;
  let otherOwner: Person;
  let wideAdmin: Person;
  let narrowAdmin: Person;
  let viewer: Person;
  let academyAdmin: ReturnType<typeof authAs>;
  let orgId: string;
  let otherOrgId: string;
  let alpha: string;
  let bravo: string;
  let otherAcademy: string;
  let domainId: string;
  const slug = testSlug("hubp");
  const host = `${testSlug("hubp")}.horizon.example`;

  const save = (auth: ReturnType<typeof authAs>, academyIds: string[], id = orgId) =>
    tenancy.saveOrgSiteHub(
      { id, idempotencyKey: idem(), enabled: true, slug, academyIds },
      { authData: auth },
    );
  const setMain = (auth: ReturnType<typeof authAs>, main: boolean, id = orgId) =>
    tenancy.setOrgHubDomainMain({ id, domainId, idempotencyKey: idem(), main }, { authData: auth });
  const verify = (auth: ReturnType<typeof authAs>, id = orgId) =>
    tenancy.verifyOrgHubDomain({ id, domainId, idempotencyKey: idem() }, { authData: auth });

  const addMember = async (who: Person, role: "admin" | "viewer", academyIds: string[] | null) =>
    tenancy.addOrganizationMember(
      {
        idempotencyKey: idem(),
        id: orgId,
        email: who.email,
        name: `${role} Haddad`,
        role,
        academyIds,
      },
      { authData: owner.auth },
    );

  beforeAll(async () => {
    owner = await person("hubowner");
    otherOwner = await person("hubother");
    wideAdmin = await person("hubwide");
    narrowAdmin = await person("hubnarrow");
    viewer = await person("hubviewer");
    const staff = await person("hubstaff");
    alpha = (
      await tenancy.createAcademy(academy(testSlug("hpa"), `Alpha ${slug}`), {
        authData: owner.auth,
      })
    ).tenantId;
    orgId = only((await tenancy.myOrganizations({ authData: owner.auth })).organizations, "org").id;
    bravo = (
      await tenancy.createOrganizationAcademy(
        { ...academy(testSlug("hpb"), `Bravo ${slug}`), id: orgId },
        { authData: owner.auth },
      )
    ).tenantId;
    otherAcademy = (
      await tenancy.createAcademy(academy(testSlug("hpx"), `Other ${slug}`), {
        authData: otherOwner.auth,
      })
    ).tenantId;
    otherOrgId = only(
      (await tenancy.myOrganizations({ authData: otherOwner.auth })).organizations,
      "other org",
    ).id;
    for (const t of [alpha, bravo, otherAcademy]) {
      await publish(t);
      await noTrial(t);
    }
    await addMember(wideAdmin, "admin", null);
    await addMember(narrowAdmin, "admin", [bravo]);
    await addMember(viewer, "viewer", null);
    // An admin of the academy itself, by a grant on its root: no organization role at all.
    academyAdmin = authAs({
      tenantID: alpha,
      userID: staff.userId,
      name: "hubstaff",
      grants: [grant("admin", await rootPathOf(alpha))],
    });
    // The owner saves the hub (stored in Alpha, the first academy by name) and adds its domain.
    if (!(await save(owner.auth, [alpha, bravo])).enabled) throw new Error("the hub was not saved");
    await tenancy.startAddOn({ tenantId: bravo, addOn: "own_domain", source: "purchase" });
    domainId = (
      await tenancy.addOrgHubDomain(
        { id: orgId, idempotencyKey: idem(), hostname: host },
        { authData: owner.auth },
      )
    ).id;
  }, 240_000);

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("saveOrgSiteHub: only the organization's owner / admin, within their reach", async () => {
    expect(await code(save(otherOwner.auth, [alpha]))).toBe("not_found");
    expect(await code(save(academyAdmin, [alpha]))).toBe("not_found");
    expect(await code(save(viewer.auth, [alpha, bravo]))).toBe("permission_denied");
    // An admin who reaches Bravo only can't list Alpha (it is not one of theirs to list) …
    expect(await code(save(narrowAdmin.auth, [alpha, bravo]))).toBe("invalid_argument");
    // … and replaces only their part of the list: Alpha, outside their reach, stays listed.
    const narrow = await save(narrowAdmin.auth, [bravo]);
    expect(narrow.academies.map((x) => x.tenantId)).toEqual([bravo]);
    const wide = await save(wideAdmin.auth, [alpha, bravo]);
    expect(wide.academies.filter((x) => x.listed).map((x) => x.tenantId)).toEqual([alpha, bravo]);
    const back = await save(owner.auth, [alpha, bravo]);
    expect(back.slug).toBe(slug);
  });

  it("saveOrgSiteHub: organization and tenant ids from the client are ignored", async () => {
    // Ids added to the body, and a tenant naming another organization's academy, change nothing:
    // the write lands on the organization in the path, by the caller's own membership.
    const body = {
      id: orgId,
      idempotencyKey: idem(),
      enabled: true,
      slug,
      academyIds: [alpha, bravo],
      accountId: otherOrgId,
      tenantId: otherAcademy,
    };
    const hinted = authAs({ tenantID: otherAcademy, userID: owner.userId, name: "hubowner" });
    const saved = await tenancy.saveOrgSiteHub(body, { authData: hinted });
    expect(saved.organization.id).toBe(orgId);
    const theirs = await tenancy.orgSiteHub({ id: otherOrgId }, { authData: otherOwner.auth });
    expect(theirs.enabled).toBe(false);
    expect(theirs.slug).not.toBe(slug);
    // Another organization's academy can't be listed on this hub …
    expect(await code(save(owner.auth, [alpha, otherAcademy]))).toBe("invalid_argument");
    // … and the other owner, sending this organization's academy as their tenant, learns nothing.
    const otherHinted = authAs({ tenantID: alpha, userID: otherOwner.userId, name: "hubother" });
    expect(await code(save(otherHinted, [alpha]))).toBe("not_found");
    expect(await code(setMain(otherHinted, true))).toBe("not_found");
    expect(await code(verify(otherHinted))).toBe("not_found");
    // The other owner's own organization doesn't hold this domain.
    expect(await code(setMain(otherOwner.auth, true, otherOrgId))).toBe("not_found");
  });

  it("setOrgHubDomainMain: only the organization's owner / admin reaching the hub's academy", async () => {
    expect(await code(setMain(otherOwner.auth, false))).toBe("not_found");
    expect(await code(setMain(academyAdmin, false))).toBe("not_found");
    expect(await code(setMain(viewer.auth, false))).toBe("permission_denied");
    // The domain row lives in Alpha, outside this admin's reach: as if it didn't exist.
    expect(await code(setMain(narrowAdmin.auth, false))).toBe("not_found");
    // Adding one there is refused for the same reason.
    expect(
      await code(
        tenancy.addOrgHubDomain(
          { id: orgId, idempotencyKey: idem(), hostname: `${testSlug("hubq")}.horizon.example` },
          { authData: narrowAdmin.auth },
        ),
      ),
    ).toBe("permission_denied");
    expect((await setMain(wideAdmin.auth, false)).isMain).toBe(false);
    expect((await setMain(owner.auth, true)).isMain).toBe(true);
  });

  it("verifyOrgHubDomain: only the organization's owner / admin reaching the hub's academy", async () => {
    const lookups = [
      vi.spyOn(dns, "resolveTxt").mockResolvedValue([]),
      vi.spyOn(dns, "resolveCname").mockResolvedValue([]),
      vi.spyOn(dns, "resolve4").mockResolvedValue([]),
      vi.spyOn(dns, "resolve6").mockResolvedValue([]),
    ];
    expect(await code(verify(otherOwner.auth))).toBe("not_found");
    expect(await code(verify(academyAdmin))).toBe("not_found");
    expect(await code(verify(viewer.auth))).toBe("permission_denied");
    expect(await code(verify(narrowAdmin.auth))).toBe("not_found");
    // Refused before any lookup: the guard and the reach come first.
    expect(lookups.every((s) => s.mock.calls.length === 0)).toBe(true);
    const checked = await verify(wideAdmin.auth);
    expect(checked).toMatchObject({ id: domainId, hostname: host });
    expect(checked.status).not.toBe("verified");
    expect((await verify(owner.auth)).hostname).toBe(host);
  });
});
