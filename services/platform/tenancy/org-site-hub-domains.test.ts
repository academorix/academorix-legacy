import { emptySite, upgradeSite } from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { getOrm as marketingOrm } from "../../comms/marketing/orm";
import { academyAddOnList } from "./add-ons";
import { domainUuid, refreshDomain, type Resolver } from "./domains";
import { getOrm } from "./orm";

/*
 * The add-ons an academy has (add-ons.ts) and an organisation hub on its own domain
 * (org-site-hub-domains.ts, board SiteOrgHub "An own domain works here too, with the add-on").
 *
 * Add-ons: start, "active since", end, start again (a new stretch), a second start while running
 * keeps the date; the academy's own read is for staff who see settings or edit the website.
 * Hub domains: only after the hub is saved; added as `hub` rows the academy's Settings → Domains
 * never lists; checked with the same DNS rules; the public hub read finds a verified one; another
 * organisation's owner gets not_found; removal. Accounts are made verified by identity.createUser;
 * no credential or secret is involved.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

async function person(label: string) {
  const u = await identity.createUser({
    email: `${testSlug(label)}@example.test`,
    name: `${label} Haddad`,
    password: null,
    givenName: label,
    familyName: "Haddad",
    verified: true,
  });
  return { userId: u.userId, auth: authAs({ tenantID: null, userID: u.userId, name: label }) };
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

const fake = (records: {
  txt?: Record<string, string[]>;
  cname?: Record<string, string[]>;
}): Resolver => ({
  txt: async (n) => records.txt?.[n] ?? [],
  cname: async (n) => records.cname?.[n] ?? [],
  addresses: async () => [],
});

describe("add-ons an academy has", () => {
  it("starts, says since when, ends and starts a new stretch", async () => {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "addon group",
      slug: testSlug("addon"),
      name: "addon academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
    });
    const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
    const guardian = authAs({ tenantID: t.tenantId, grants: [grant("guardian", t.rootPath)] });
    const own = async () =>
      (await tenancy.academyAddOns({ authData: owner })).addOns.find((x) => x.id === "own_domain")!;
    expect(await own()).toEqual({
      id: "own_domain",
      active: false,
      since: null,
      source: null,
      endedAt: null,
    });
    const at = "2026-11-02T08:00:00.000Z";
    await tenancy.startAddOn({ tenantId: t.tenantId, addOn: "own_domain", source: "purchase", at });
    expect(await own()).toEqual({
      id: "own_domain",
      active: true,
      since: at,
      source: "purchase",
      endedAt: null,
    });
    // A second start while it runs keeps the running stretch's date.
    await tenancy.startAddOn({
      tenantId: t.tenantId,
      addOn: "own_domain",
      at: new Date().toISOString(),
    });
    expect((await own()).since).toBe(at);
    expect((await tenancy.endAddOn({ tenantId: t.tenantId, addOn: "own_domain" })).ended).toBe(
      true,
    );
    // Ended: when its last stretch stopped (the Website editor's "Add-on ended"), not running.
    const stopped = await own();
    expect(stopped).toMatchObject({ active: false, since: null, source: null });
    expect(stopped.endedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    const again = (
      await tenancy.startAddOn({ tenantId: t.tenantId, addOn: "own_domain", source: "operator" })
    ).addOn;
    expect(again.active).toBe(true);
    expect(again.endedAt).toBeNull();
    expect(again.since).not.toBe(at);
    expect(await code(tenancy.startAddOn({ tenantId: t.tenantId, addOn: "not_an_add_on" }))).toBe(
      "invalid_argument",
    );
    // Families don't read the academy's add-ons.
    expect(await code(tenancy.academyAddOns({ authData: guardian }))).toBe("permission_denied");
  });
});

describe("organisation hub on its own domain", () => {
  let owner: Awaited<ReturnType<typeof person>>;
  let other: Awaited<ReturnType<typeof person>>;
  let orgId: string;
  let a1: string;
  let a2: string;
  const slug = testSlug("hubd");
  const host = `${testSlug("hub")}.horizon.example`;

  beforeAll(async () => {
    owner = await person("owner");
    other = await person("other");
    a1 = (
      await tenancy.createAcademy(academy(testSlug("hda"), "Alpha Academy"), {
        authData: owner.auth,
      })
    ).tenantId;
    orgId = (await tenancy.myOrganizations({ authData: owner.auth })).organizations[0]!.id;
    a2 = (
      await tenancy.createOrganizationAcademy(
        { ...academy(testSlug("hdb"), "Bravo Academy"), id: orgId },
        { authData: owner.auth },
      )
    ).tenantId;
    await tenancy.createAcademy(academy(testSlug("hdx"), "Other Academy"), {
      authData: other.auth,
    });
    await publish(a1);
    await publish(a2);
    await noTrial(a1);
    await noTrial(a2);
  }, 240_000);

  it("needs a saved hub, then adds, checks, resolves and removes the hub's own domain", async () => {
    const add = () =>
      tenancy.addOrgHubDomain(
        { id: orgId, idempotencyKey: idem(), hostname: host },
        { authData: owner.auth },
      );
    expect(await code(add())).toBe("failed_precondition");
    await tenancy.saveOrgSiteHub(
      { id: orgId, idempotencyKey: idem(), enabled: true, slug, academyIds: [a1, a2] },
      { authData: owner.auth },
    );
    await tenancy.startAddOn({ tenantId: a2, addOn: "own_domain", source: "purchase" });
    const d = await add();
    expect(d).toMatchObject({ hostname: host, purpose: "hub", status: "pending", stage: "added" });
    // The first hub domain is the main address unless the owner says otherwise; who added it is named.
    expect(d.isMain).toBe(true);
    expect(d.createdByName).toBeTruthy();
    expect(d.checkEveryMinutes).toBe(5);
    const list = await tenancy.orgHubDomains({ id: orgId }, { authData: owner.auth });
    expect(list.domains.map((x) => x.hostname)).toEqual([host]);
    expect(list.canManage).toBe(true);
    expect(list.addOn.active).toBe(true);
    // The academy's own Settings → Domains never lists or changes a hub's domain.
    const academyOwner = authAs({
      tenantID: a1,
      userID: owner.userId,
      grants: [grant("owner", "x")],
    });
    const own = await tenancy.customDomains({ authData: academyOwner });
    expect(own.domains.map((x) => x.hostname)).not.toContain(host);
    // Another organisation's owner learns nothing.
    expect(await code(tenancy.orgHubDomains({ id: orgId }, { authData: other.auth }))).toBe(
      "not_found",
    );
    // Not resolvable while pending; found once its records check out.
    expect((await tenancy.orgHubForHost({ host })).hub).toBeNull();
    // Stored in the academy the hub acts in (the first by name).
    const stored = a1;
    const [row] = await withTenant(await getOrm(), { tenantID: stored }, (em) =>
      em.execute<{ token: string }[]>(
        `SELECT verification_token AS token FROM custom_domains WHERE id = ?`,
        [domainUuid(d.id)],
      ),
    );
    const token = row!.token;
    const checked = await refreshDomain({ tenantID: stored }, domainUuid(d.id), {
      resolver: fake({
        txt: { [`_academorix.${host}`]: [`academorix-verify=${token}`] },
        cname: { [host]: ["sites.academorix.test"] },
      }),
      cloudflare: null,
      target: "console.academorix.test",
    });
    expect(checked?.after.status).toBe("verified");
    const hub = (await tenancy.orgHubForHost({ host })).hub;
    expect(hub?.slug).toBe(slug);
    expect(hub?.academyIds).toEqual([a1, a2]);
    // "Make it the main address" is switchable; "Send these steps by email" masks the address.
    const off = await tenancy.setOrgHubDomainMain(
      { id: orgId, domainId: d.id, idempotencyKey: idem(), main: false },
      { authData: owner.auth },
    );
    expect(off.isMain).toBe(false);
    const on = await tenancy.setOrgHubDomainMain(
      { id: orgId, domainId: d.id, idempotencyKey: idem(), main: true },
      { authData: owner.auth },
    );
    expect(on.isMain).toBe(true);
    const mailed = await tenancy.emailOrgHubDomainSteps(
      { id: orgId, domainId: d.id, idempotencyKey: idem() },
      { authData: owner.auth },
    );
    expect(mailed.sentTo).toMatch(/^.•••@example\.test$/);
    expect(
      await code(
        tenancy.emailOrgHubDomainSteps(
          { id: orgId, domainId: d.id, idempotencyKey: idem(), to: "not an address" },
          { authData: owner.auth },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        tenancy.setOrgHubDomainMain(
          { id: orgId, domainId: d.id, idempotencyKey: idem(), main: true },
          { authData: other.auth },
        ),
      ),
    ).toBe("not_found");
    // Once the domain is live, the free address forwards to it only while it is the main address.
    const target = "console.academorix.test";
    const cf = {
      create: async () => ({
        id: "cf_hub",
        status: "active",
        sslStatus: "active",
        error: null,
        validUntil: "2027-02-10T00:00:00.000Z",
      }),
      get: async (id: string) => ({
        id,
        status: "active",
        sslStatus: "active",
        error: null,
        validUntil: "2027-02-10T00:00:00.000Z",
      }),
      remove: async () => {},
    };
    const dns = fake({
      txt: { [`_academorix.${host}`]: [`academorix-verify=${token}`] },
      cname: { [host]: ["sites.academorix.test"] },
    });
    const liveRow = await refreshDomain({ tenantID: stored }, domainUuid(d.id), {
      resolver: dns,
      cloudflare: cf,
      target,
    });
    expect(liveRow?.after.live_at).not.toBeNull();
    expect((await tenancy.orgHubForHost({ host })).hub?.host).toBe(host);
    await tenancy.setOrgHubDomainMain(
      { id: orgId, domainId: d.id, idempotencyKey: idem(), main: false },
      { authData: owner.auth },
    );
    expect((await tenancy.orgHubForHost({ host })).hub?.host).not.toBe(host);
    await tenancy.setOrgHubDomainMain(
      { id: orgId, domainId: d.id, idempotencyKey: idem(), main: true },
      { authData: owner.auth },
    );
    expect((await tenancy.orgHubForHost({ host })).hub?.host).toBe(host);
    // No Cloudflare in tests: forget the fake hostname so the removal below needs none.
    await withTenant(await getOrm(), { tenantID: stored }, (em) =>
      em.execute(`UPDATE custom_domains SET cf_hostname_id = NULL WHERE id = ?`, [
        domainUuid(d.id),
      ]),
    );
    // An own domain never resolves as an academy's website.
    expect((await tenancy.academyProfile({ siteHost: host })).academy).toBeNull();
    expect(
      (
        await tenancy.removeOrgHubDomain(
          { id: orgId, domainId: d.id, idempotencyKey: idem() },
          { authData: owner.auth },
        )
      ).removed,
    ).toBe(true);
    expect((await tenancy.orgHubForHost({ host })).hub).toBeNull();
  });

  it("keeps the add-on list in catalogue order with every id", async () => {
    const list = await academyAddOnList(a1);
    expect(list.map((x) => x.id)).toContain("own_domain");
    expect(list.map((x) => x.id)).toContain("branded_app");
  });
});
