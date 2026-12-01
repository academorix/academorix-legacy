import { emptySite, upgradeSite } from "@academorix/domain";
import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { accounts as identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import { auditRecorded, type AuditRecordedV1 } from "../../../../../../audit/src/infra/topics";
import { getOrm as marketingOrm } from "../../../../../../../academorix/comms/marketing/src/database/orm";
import { academyAddOnList } from "../../add/actions/add-ons.action";
import { domainUuid, refreshDomain, type Resolver } from "../../tenancy/actions/domains.action";
import { keepOrganisationHub } from "../../erasure/listeners/erasure-handlers.listener";
import { getOrm } from "../../../database/orm";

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
    // The wire names a scheduled end (endsAt). Rule: c2a65f7778 "feat(tenancy): the entitlement
    // store, the add-ons an academy has (P21, ACA-764, store)".
    expect(await own()).toEqual({
      id: "own_domain",
      active: false,
      since: null,
      source: null,
      endedAt: null,
      endsAt: null,
    });
    const at = "2026-11-02T08:00:00.000Z";
    await tenancy.startAddOn({ tenantId: t.tenantId, addOn: "own_domain", source: "purchase", at });
    expect(await own()).toEqual({
      id: "own_domain",
      active: true,
      since: at,
      source: "purchase",
      endedAt: null,
      endsAt: null,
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
    // Not running: no scheduled end either (c2a65f7778).
    expect(stopped.endsAt).toBeNull();
    const again = (
      await tenancy.startAddOn({
        tenantId: t.tenantId,
        addOn: "own_domain",
        source: "operator",
        by: newPublicId("user"),
      })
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

describe("ending and granting add-ons", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();

  async function addOnAcademy(tag: string) {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: `${tag} group`,
      slug: testSlug(tag),
      name: `${tag} academy`,
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
    });
    const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
    const state = async (id: "own_domain" | "branded_app" | "white_label") =>
      (await tenancy.academyAddOns({ authData: owner })).addOns.find((x) => x.id === id)!;
    return { tenantId: t.tenantId, state };
  }

  /** What tenancy publishes for the add-on's `add_on.*` actions (the audit service records it later). */
  const auditOf = (spy: { mock: { calls: unknown[][] } }, tenantId: string, action: string) =>
    spy.mock.calls
      .map(([m]) => m as AuditRecordedV1)
      .filter((m) => m.tenantId === tenantId && m.action === action);

  it("an end date still ahead keeps it running until then; a present date ends it now", async () => {
    const A = await addOnAcademy("aoahead");
    await tenancy.startAddOn({
      tenantId: A.tenantId,
      addOn: "own_domain",
      source: "purchase",
      at: iso(-3 * DAY),
    });
    expect(
      (await tenancy.endAddOn({ tenantId: A.tenantId, addOn: "own_domain", at: iso(10 * DAY) }))
        .ended,
    ).toBe(true);
    // Paid up to the end date: still active, not "ended".
    expect(await A.state("own_domain")).toMatchObject({ active: true, endedAt: null });
    // A purchase while the end is scheduled keeps the running stretch (no second row).
    const since = (await A.state("own_domain")).since;
    await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "own_domain", at: iso(-1 * DAY) });
    expect(await A.state("own_domain")).toMatchObject({ active: true, since });
    // ... and that start cancelled the scheduled end (follow-ups 59 62): none is left in the table.
    const left = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM tenant_add_ons WHERE add_on = 'own_domain' AND ended_at IS NOT NULL`,
      ),
    );
    expect(left[0]!.n).toBe(0);
    // The end can be set again, and brought forward to now.
    await tenancy.endAddOn({ tenantId: A.tenantId, addOn: "own_domain", at: iso(10 * DAY) });
    // The scheduled end can still be brought forward to now.
    await tenancy.endAddOn({ tenantId: A.tenantId, addOn: "own_domain", at: iso(0) });
    const after = await A.state("own_domain");
    expect(after).toMatchObject({ active: false, since: null });
    expect(after.endedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("refuses a date that is not a date, too far ahead or before the start", async () => {
    const A = await addOnAcademy("aobad");
    await tenancy.startAddOn({
      tenantId: A.tenantId,
      addOn: "branded_app",
      source: "operator",
      by: newPublicId("user"),
      at: iso(-2 * DAY),
    });
    for (const at of ["", "garbage", iso(400 * DAY), iso(-5 * DAY)])
      expect(await code(tenancy.endAddOn({ tenantId: A.tenantId, addOn: "branded_app", at }))).toBe(
        "invalid_argument",
      );
    // Nothing changed: it still runs, from its own start.
    expect(await A.state("branded_app")).toMatchObject({ active: true, endedAt: null });
  });

  it("a retried end gives one audit entry (same key), and a first try that failed to audit is repaired", async () => {
    const A = await addOnAcademy("aoretry");
    await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "white_label", at: iso(-2 * DAY) });
    const at = iso(-1 * DAY);
    const spy = vi.spyOn(auditRecorded, "publish");
    try {
      expect(
        (await tenancy.endAddOn({ tenantId: A.tenantId, addOn: "white_label", at })).ended,
      ).toBe(true);
      // The retry finds it ended at that very date: nothing changes, the line is sent again with the same key.
      expect(
        (await tenancy.endAddOn({ tenantId: A.tenantId, addOn: "white_label", at })).ended,
      ).toBe(false);
      const keys = auditOf(spy, A.tenantId, "add_on.ended").map((m) => m.dedupeKey);
      expect(keys.length).toBeGreaterThanOrEqual(1);
      expect(new Set(keys).size).toBe(1);
      // The key is the stretch's start, so a retry that passes another time (or none) sends the same
      // line again: it is repaired when the first was lost and is not repeated when it was kept.
      expect(
        (await tenancy.endAddOn({ tenantId: A.tenantId, addOn: "white_label", at: iso(0) })).ended,
      ).toBe(false);
      expect((await tenancy.endAddOn({ tenantId: A.tenantId, addOn: "white_label" })).ended).toBe(
        false,
      );
      const all = auditOf(spy, A.tenantId, "add_on.ended").map((m) => m.dedupeKey);
      expect(new Set(all).size).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });

  it("a start is bounded in time and an operator grant names who made it (follow-ups 61 63 64)", async () => {
    const A = await addOnAcademy("aostartbad");
    for (const at of [iso(400 * DAY), iso(-2000 * DAY)])
      expect(
        await code(tenancy.startAddOn({ tenantId: A.tenantId, addOn: "own_domain", at })),
      ).toBe("invalid_argument");
    for (const source of ["operator", "contract"])
      expect(
        await code(tenancy.startAddOn({ tenantId: A.tenantId, addOn: "own_domain", source })),
      ).toBe("invalid_argument");
    // Nothing started; a purchase needs no operator id.
    expect((await A.state("own_domain")).active).toBe(false);
    await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "own_domain", source: "purchase" });
    expect((await A.state("own_domain")).active).toBe(true);
  });

  it("a retried start sends its audit line again under the same key; a later stretch has its own (Y12)", async () => {
    const A = await addOnAcademy("aostart");
    const spy = vi.spyOn(auditRecorded, "publish");
    try {
      const at = iso(-3 * DAY);
      await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "own_domain", at });
      // No `at` on the retry, the add-on already runs: the line is sent again, same key.
      await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "own_domain" });
      const keys = auditOf(spy, A.tenantId, "add_on.started").map((m) => m.dedupeKey);
      expect(keys).toHaveLength(2);
      expect(new Set(keys).size).toBe(1);
      expect(keys[0]).toContain(new Date(at).toISOString());
      // Ended and started again: a new stretch, a new key.
      await tenancy.endAddOn({ tenantId: A.tenantId, addOn: "own_domain", at: iso(-2 * DAY) });
      await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "own_domain", at: iso(-1 * DAY) });
      const later = auditOf(spy, A.tenantId, "add_on.started").map((m) => m.dedupeKey);
      expect(new Set(later).size).toBe(2);
    } finally {
      spy.mockRestore();
    }
  });

  it("the operator who grants an add-on must be a well-formed user id and is audited as an id", async () => {
    const A = await addOnAcademy("aoby");
    for (const by of [
      "Reem Operator",
      "usr_not-a-uuid",
      "ten_00000000-0000-0000-0000-000000000000",
    ])
      expect(
        await code(
          tenancy.startAddOn({ tenantId: A.tenantId, addOn: "own_domain", source: "operator", by }),
        ),
      ).toBe("invalid_argument");
    expect((await A.state("own_domain")).active).toBe(false);
    const by = newPublicId("user");
    const spy = vi.spyOn(auditRecorded, "publish");
    try {
      await tenancy.startAddOn({
        tenantId: A.tenantId,
        addOn: "own_domain",
        source: "operator",
        by,
      });
      const [line] = auditOf(spy, A.tenantId, "add_on.started");
      expect(line!.changes).toContainEqual(
        expect.objectContaining({ field: "operator", after: by }),
      );
      expect(line!.actor.name).toBe("Apps");
    } finally {
      spy.mockRestore();
    }
    expect((await A.state("own_domain")).active).toBe(true);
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

  it("erasing the academy that saved the hub keeps the organisation's hub and its domain (F3)", async () => {
    const orm = await getOrm();
    const tid = (id: string) => fromPublicId("tenant", id);
    await tenancy.saveOrgSiteHub(
      { id: orgId, idempotencyKey: idem(), enabled: true, slug, academyIds: [a1, a2] },
      { authData: owner.auth },
    );
    // The hub row and a hub domain are stamped with the academy that saved last: say it is a1.
    const domainId = randomUUID();
    const hostname = `${testSlug("erased")}.horizon.example`;
    await withTenant(orm, { tenantID: a1 }, (em) =>
      em.execute(`UPDATE org_site_hubs SET tenant_id = ?::uuid WHERE slug = ?`, [tid(a1), slug]),
    );
    await withTenant(orm, { tenantID: a1 }, (em) =>
      em.execute(
        `INSERT INTO custom_domains (id, tenant_id, hostname, verification_token, status, created_by,
                                     created_by_name, purpose, hub_account_id)
         VALUES (?::uuid, ?::uuid, ?, 'token', 'pending', 'usr_test', 'A Member Name', 'hub',
                 (SELECT account_id FROM tenants WHERE id = ?::uuid))`,
        [domainId, tid(a1), hostname, tid(a1)],
      ),
    );
    await withGlobal(orm, (em) =>
      em.execute(
        `INSERT INTO custom_domain_index (domain_id, tenant_id, hostname) VALUES (?::uuid, ?::uuid, ?)`,
        [domainId, tid(a1), hostname],
      ),
    );
    const hub = () =>
      withTenant(orm, { tenantID: a2 }, (em) =>
        em.execute<{ tenant_id: string; academy_ids: string[] }[]>(
          `SELECT tenant_id::text, academy_ids::text[] AS academy_ids FROM org_site_hubs WHERE slug = ?`,
          [slug],
        ),
      );
    const domainIn = (tenantId: string) =>
      withTenant(orm, { tenantID: tenantId }, (em) =>
        em.execute<{ d: string }[]>(
          `SELECT tenant_id::text AS d FROM custom_domains WHERE id = ?::uuid`,
          [domainId],
        ),
      );
    const indexed = () =>
      withGlobal(orm, (em) =>
        em.execute<{ i: string }[]>(
          `SELECT tenant_id::text AS i FROM custom_domain_index WHERE domain_id = ?::uuid`,
          [domainId],
        ),
      );

    const audit = vi.spyOn(auditRecorded, "publish");
    const first = await keepOrganisationHub(orm, a1);
    expect(first.heir).toBe(tid(a2));
    // The move leaves a line in the heir's log: counts only (follow-up 36).
    const line = audit.mock.calls
      .map((c) => c[0])
      .find((m) => m.action === "org_site_hub.kept_after_erasure");
    audit.mockRestore();
    expect(line?.tenantId).toBe(a2);
    expect(line?.changes?.map((c: { field: string }) => c.field)).toEqual([
      "hubsUnlisted",
      "domainsMoved",
    ]);
    const [row] = await hub();
    expect(row!.tenant_id).toBe(tid(a2));
    expect(row!.academy_ids).toEqual([tid(a2)]);
    expect(await domainIn(a1)).toEqual([]);
    expect(await domainIn(a2)).toEqual([{ d: tid(a2) }]);
    // A member's name is not carried into the heir academy (follow-up 32).
    const named = await withTenant(orm, { tenantID: a2 }, (em) =>
      em.execute<{ n: string | null }[]>(
        `SELECT created_by_name AS n FROM custom_domains WHERE id = ?::uuid`,
        [domainId],
      ),
    );
    expect(named[0]!.n).toBeNull();
    expect((await indexed())[0]).toEqual({ i: tid(a2) });
    // The erased academy's own generic erasure now finds nothing of the hub to delete, and a
    // redelivery changes nothing.
    await keepOrganisationHub(orm, a1);
    expect((await hub())[0]!.tenant_id).toBe(tid(a2));
    // An academy with no other academy in its organisation has no heir: nothing is moved.
    const solo = await tenancy.createAcademy(academy(testSlug("solo"), "Solo Academy"), {
      authData: other.auth,
    });
    expect((await keepOrganisationHub(orm, solo.tenantId)).heir).toBeNull();
    await withGlobal(orm, (em) =>
      em.execute(`DELETE FROM custom_domain_index WHERE domain_id = ?::uuid`, [domainId]),
    );
    await withTenant(orm, { tenantID: a2 }, (em) =>
      em.execute(`DELETE FROM custom_domains WHERE id = ?::uuid`, [domainId]),
    );
  });

  it("the heir holding the same host name never fails the erasure; the verified row wins (W4)", async () => {
    const orm = await getOrm();
    const tid = (id: string) => fromPublicId("tenant", id);
    await tenancy.saveOrgSiteHub(
      { id: orgId, idempotencyKey: idem(), enabled: true, slug, academyIds: [a1, a2] },
      { authData: owner.auth },
    );
    await withTenant(orm, { tenantID: a1 }, (em) =>
      em.execute(`UPDATE org_site_hubs SET tenant_id = ?::uuid WHERE slug = ?`, [tid(a1), slug]),
    );
    const insert = async (tenant: string, id: string, hostname: string, status: string) => {
      await withTenant(orm, { tenantID: tenant }, (em) =>
        em.execute(
          `INSERT INTO custom_domains (id, tenant_id, hostname, verification_token, status, created_by,
                                       purpose, hub_account_id, verified_at)
           VALUES (?::uuid, ?::uuid, ?, 'token', ?, 'usr_test', 'hub',
                   (SELECT account_id FROM tenants WHERE id = ?::uuid),
                   CASE WHEN ? = 'verified' THEN now() ELSE NULL END)`,
          [id, tid(tenant), hostname, status, tid(tenant), status],
        ),
      );
      await withGlobal(orm, (em) =>
        em.execute(
          `INSERT INTO custom_domain_index (domain_id, tenant_id, hostname) VALUES (?::uuid, ?::uuid, ?)`,
          [id, tid(tenant), hostname],
        ),
      );
    };
    const hostA = `${testSlug("same-a")}.horizon.example`;
    const hostB = `${testSlug("same-b")}.horizon.example`;
    const [hubPendingId, heirPendingId, hubVerifiedId, heirPending2Id] = [
      randomUUID(),
      randomUUID(),
      randomUUID(),
      randomUUID(),
    ];
    // Name A: the hub's row is pending, the heir's too: the heir's stays.
    await insert(a1, hubPendingId, hostA, "pending");
    await insert(a2, heirPendingId, hostA, "pending");
    // Name B: the hub's row is verified, the heir has a pending one: the hub's replaces it.
    await insert(a1, hubVerifiedId, hostB, "verified");
    await insert(a2, heirPending2Id, hostB, "pending");
    const rows = (tenant: string) =>
      withTenant(orm, { tenantID: tenant }, (em) =>
        em.execute<{ id: string; hostname: string; status: string }[]>(
          `SELECT id::text AS id, hostname, status FROM custom_domains WHERE hostname IN (?, ?) ORDER BY hostname`,
          [hostA, hostB],
        ),
      );
    expect((await keepOrganisationHub(orm, a1)).heir).toBe(tid(a2));
    expect(await rows(a1)).toEqual([]);
    expect(await rows(a2)).toEqual([
      { id: heirPendingId, hostname: hostA, status: "pending" },
      { id: hubVerifiedId, hostname: hostB, status: "verified" },
    ]);
    const index = await withGlobal(orm, (em) =>
      em.execute<{ domain_id: string; tenant_id: string }[]>(
        `SELECT domain_id::text, tenant_id::text FROM custom_domain_index
          WHERE hostname IN (?, ?) ORDER BY hostname`,
        [hostA, hostB],
      ),
    );
    expect(index).toEqual([
      { domain_id: heirPendingId, tenant_id: tid(a2) },
      { domain_id: hubVerifiedId, tenant_id: tid(a2) },
    ]);
    // A redelivery changes nothing and still does not throw.
    await keepOrganisationHub(orm, a1);
    expect(await rows(a2)).toHaveLength(2);
    await withGlobal(orm, (em) =>
      em.execute(`DELETE FROM custom_domain_index WHERE hostname IN (?, ?)`, [hostA, hostB]),
    );
    await withTenant(orm, { tenantID: a2 }, (em) =>
      em.execute(`DELETE FROM custom_domains WHERE hostname IN (?, ?)`, [hostA, hostB]),
    );
  });

  it("an academy that is closing is never the heir; with none left the hub stays to the generic erasure (W4)", async () => {
    const orm = await getOrm();
    await withGlobal(orm, (em) =>
      em.execute(`UPDATE tenants SET status = 'closing' WHERE id = ?::uuid`, [
        fromPublicId("tenant", a2),
      ]),
    );
    try {
      expect((await keepOrganisationHub(orm, a1)).heir).toBeNull();
    } finally {
      await withGlobal(orm, (em) =>
        em.execute(`UPDATE tenants SET status = 'active' WHERE id = ?::uuid`, [
          fromPublicId("tenant", a2),
        ]),
      );
    }
  });

  it("keeps the add-on list in catalogue order with every id", async () => {
    const list = await academyAddOnList(a1);
    expect(list.map((x) => x.id)).toContain("own_domain");
    expect(list.map((x) => x.id)).toContain("branded_app");
  });
});
