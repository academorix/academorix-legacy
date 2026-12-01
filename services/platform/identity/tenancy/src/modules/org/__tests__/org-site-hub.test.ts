import {
  emptySite,
  isOrgHubDocument,
  upgradeSite,
  type PublicSiteDocument,
} from "@academorix/domain";
import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { accounts as identity, marketing, tenancy } from "~encore/clients";

import { authAs, idem, testSlug } from "#lib/testing";
import { getOrm as marketingOrm } from "../../../../../../../academorix/comms/marketing/src/database/orm";
import { getOrm } from "../../../database/orm";

/*
 * The organisation hub page (board SiteOrgHub; org-site-hub.ts, marketing site-hub.ts): the
 * settings panel, saving with its checks, the public read through /sites/resolve (hub, forward,
 * off), and isolation: another organisation's owner gets not_found, can't list foreign academies
 * or take a held address, and RLS shows the row only inside its own organisation (zero rows from
 * another academy and outside any tenant; the public lookup sees published rows only).
 * Accounts are made verified by identity.createUser; no credential or secret is involved.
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

/** Publish a plain v2 site for an academy (marketing's table, as a publish leaves it). */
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

describe("organisation hub page", () => {
  let owner: Awaited<ReturnType<typeof person>>;
  let other: Awaited<ReturnType<typeof person>>;
  let orgId: string;
  let otherOrgId: string;
  let a1: string;
  let a2: string;
  let a3: string;
  let b1: string;
  const slug = testSlug("hub");

  beforeAll(async () => {
    owner = await person("owner");
    other = await person("other");
    a1 = (
      await tenancy.createAcademy(academy(testSlug("ha"), "Alpha Academy"), {
        authData: owner.auth,
      })
    ).tenantId;
    orgId = (await tenancy.myOrganizations({ authData: owner.auth })).organizations[0]!.id;
    a2 = (
      await tenancy.createOrganizationAcademy(
        { ...academy(testSlug("hb"), "Bravo Academy"), id: orgId },
        { authData: owner.auth },
      )
    ).tenantId;
    a3 = (
      await tenancy.createOrganizationAcademy(
        { ...academy(testSlug("hc"), "Charlie Academy"), id: orgId },
        { authData: owner.auth },
      )
    ).tenantId;
    b1 = (
      await tenancy.createAcademy(academy(testSlug("hx"), "Other Academy"), {
        authData: other.auth,
      })
    ).tenantId;
    otherOrgId = (await tenancy.myOrganizations({ authData: other.auth })).organizations[0]!.id;
    await publish(a1);
    await publish(a2);
    await publish(b1);
  }, 240_000); // four academies through the services: allow for a loaded machine

  it("lists every academy with its published state before anything is saved", async () => {
    const s = await tenancy.orgSiteHub({ id: orgId }, { authData: owner.auth });
    expect(s.enabled).toBe(false);
    expect(s.mode).toBe("none");
    expect(s.canEdit).toBe(true);
    expect(s.academies.map((x) => [x.tenantId, x.published, x.listed])).toEqual([
      [a1, true, false],
      [a2, true, false],
      [a3, false, false],
    ]);
  });

  it("refuses an academy without a published site, a bad address and a foreign academy", async () => {
    const save = (academyIds: string[], s = slug) =>
      tenancy.saveOrgSiteHub(
        { id: orgId, idempotencyKey: idem(), enabled: true, slug: s, academyIds },
        { authData: owner.auth },
      );
    expect(await code(save([a1, a3]))).toBe("invalid_argument");
    expect(await code(save([a1], "Not A Slug"))).toBe("invalid_argument");
    expect(await code(save([a1, b1]))).toBe("invalid_argument");
  });

  it("publishes the hub and /sites/resolve draws it", async () => {
    const s = await tenancy.saveOrgSiteHub(
      { id: orgId, idempotencyKey: idem(), enabled: true, slug, academyIds: [a1, a2] },
      { authData: owner.auth },
    );
    expect(s.mode).toBe("hub");
    expect(s.publishedAt).not.toBeNull();
    const r = await marketing.resolveSite({ host: `${slug}.sites.academorix.test`, accept: "v2" });
    expect(r.renderer).toBe("v2");
    const doc = r.site as PublicSiteDocument;
    expect(doc.pages).toEqual([]);
    expect(isOrgHubDocument(doc)).toBe(true);
    if (!isOrgHubDocument(doc)) return;
    expect(doc.orgHub.academies.map((x) => x.name)).toEqual(["Alpha Academy", "Bravo Academy"]);
    expect(doc.orgHub.forwardTo).toBeNull();
    // Published facts only: no person, price or record id on the card.
    expect(JSON.stringify(doc.orgHub)).not.toMatch(/ten_|usr_|amountMinor/);
    // A caller that can't draw v2 gets no hub.
    expect(await code(marketing.resolveSite({ host: `${slug}.sites.academorix.test` }))).toBe(
      "not_found",
    );
  });

  it("forwards with one academy and is gone when switched off", async () => {
    const one = await tenancy.saveOrgSiteHub(
      { id: orgId, idempotencyKey: idem(), enabled: true, slug, academyIds: [a1] },
      { authData: owner.auth },
    );
    expect(one.mode).toBe("forward");
    expect(one.forwardsTo).toBeTruthy();
    const r = await marketing.resolveSite({ host: `${slug}.sites.academorix.test`, accept: "v2" });
    const doc = r.site as PublicSiteDocument;
    expect(isOrgHubDocument(doc) && doc.orgHub.forwardTo).toBe(`https://${one.forwardsTo}`);
    await tenancy.saveOrgSiteHub(
      { id: orgId, idempotencyKey: idem(), enabled: false, slug, academyIds: [a1] },
      { authData: owner.auth },
    );
    expect(
      await code(marketing.resolveSite({ host: `${slug}.sites.academorix.test`, accept: "v2" })),
    ).toBe("not_found");
    await tenancy.saveOrgSiteHub(
      { id: orgId, idempotencyKey: idem(), enabled: true, slug, academyIds: [a1, a2] },
      { authData: owner.auth },
    );
  });

  it("isolation: another organisation can't read, write or take the address", async () => {
    expect(await code(tenancy.orgSiteHub({ id: orgId }, { authData: other.auth }))).toBe(
      "not_found",
    );
    expect(
      await code(
        tenancy.saveOrgSiteHub(
          { id: orgId, idempotencyKey: idem(), enabled: true, slug, academyIds: [a1] },
          { authData: other.auth },
        ),
      ),
    ).toBe("not_found");
    // Its own hub can't take the held address, nor an academy workspace's.
    const take = (s: string) =>
      tenancy.saveOrgSiteHub(
        { id: otherOrgId, idempotencyKey: idem(), enabled: true, slug: s, academyIds: [b1] },
        { authData: other.auth },
      );
    expect(await code(take(slug))).toBe("already_exists");
    const { academy: bravo } = await tenancy.academyProfile({ tenantId: a2 });
    expect(await code(take(bravo!.slug))).toBe("already_exists");
    // Client-supplied academy ids of another organisation are refused.
    expect(
      await code(
        tenancy.saveOrgSiteHub(
          {
            id: otherOrgId,
            idempotencyKey: idem(),
            enabled: true,
            slug: testSlug("hy"),
            academyIds: [a1],
          },
          { authData: other.auth },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("the address namespace is shared both ways: a hub's address is held against an academy, an academy's old address against a hub", async () => {
    // Hub -> academy: sign-up, an address change and a new academy all see the hub's address, though
    // RLS hides the row from every other organisation (the slug lookup policy, migration 61).
    expect(await tenancy.workspaceSlugAvailability({ slug })).toMatchObject({
      available: false,
      reason: "taken",
    });
    expect(
      await code(
        tenancy.createAcademy(academy(slug, "Hub Slug Academy"), { authData: other.auth }),
      ),
    ).toBe("already_exists");

    // Academy -> hub: an address inside an academy's 90-day redirect window can't be taken by a hub.
    const free = testSlug("hz");
    const until = new Date(Date.now() + 30 * 86_400_000);
    await withGlobal(await getOrm(), (em) =>
      em.execute(
        `UPDATE tenants SET previous_slug = ?, previous_slug_until = ? WHERE id = ?::uuid`,
        [free, until, fromPublicId("tenant", b1)],
      ),
    );
    const take = (s: string) =>
      tenancy.saveOrgSiteHub(
        { id: otherOrgId, idempotencyKey: idem(), enabled: true, slug: s, academyIds: [b1] },
        { authData: other.auth },
      );
    expect(await code(take(free))).toBe("already_exists");
    // Once the window has passed the address is free for a hub again.
    await withGlobal(await getOrm(), (em) =>
      em.execute(`UPDATE tenants SET previous_slug_until = ? WHERE id = ?::uuid`, [
        new Date(Date.now() - 1000),
        fromPublicId("tenant", b1),
      ]),
    );
    expect(await code(take(free))).toBe("ok");
  });

  it("organisations share the namespace both ways: a hub can't take another organisation's address, nor an organisation another's hub label (SI15)", async () => {
    // Hub -> organisation address: the other organisation holds `held`; this organisation's hub can't.
    const held = testSlug("hq");
    await tenancy.setOrganizationAddress(
      { id: otherOrgId, idempotencyKey: idem(), slug: held },
      { authData: other.auth },
    );
    const save = (s: string) =>
      tenancy.saveOrgSiteHub(
        { id: orgId, idempotencyKey: idem(), enabled: true, slug: s, academyIds: [a1] },
        { authData: owner.auth },
      );
    expect(await code(save(held))).toBe("already_exists");
    // Organisation address -> hub label: this organisation's hub holds `slug`; the other
    // organisation can't take it as its address, while this one may keep its own hub label.
    expect(await code(save(slug))).toBe("ok");
    expect(
      await code(
        tenancy.setOrganizationAddress(
          { id: otherOrgId, idempotencyKey: idem(), slug },
          { authData: other.auth },
        ),
      ),
    ).toBe("already_exists");
    expect(
      await code(
        tenancy.setOrganizationAddress(
          { id: orgId, idempotencyKey: idem(), slug },
          { authData: owner.auth },
        ),
      ),
    ).toBe("ok");
  });

  it("an admin who reaches some academies replaces only their part of the hub list, and the row keeps its stamp (SI25)", async () => {
    const orm = await getOrm();
    const limited = await person("limited");
    await withGlobal(orm, (em) =>
      em.execute(
        `INSERT INTO account_members (account_id, user_id, role, academy_ids, created_at, updated_at)
         VALUES (?::uuid, ?, 'admin', ?::text[], now(), now())
         ON CONFLICT (account_id, user_id) DO UPDATE SET academy_ids = EXCLUDED.academy_ids`,
        [fromPublicId("account", orgId), limited.userId, `{${a1}}`],
      ),
    );
    const save = (who: { auth: ReturnType<typeof authAs> }, s: string, academyIds: string[]) =>
      tenancy.saveOrgSiteHub(
        { id: orgId, idempotencyKey: idem(), enabled: true, slug: s, academyIds },
        { authData: who.auth },
      );
    // The owner lists a1 and a2; the admin who reaches only a1 saves a list of a1 alone.
    expect(await code(save(owner, slug, [a1, a2]))).toBe("ok");
    expect(await code(save(limited, slug, [a1]))).toBe("ok");
    expect(
      (await tenancy.orgSiteHub({ id: orgId }, { authData: owner.auth })).academies.length,
    ).toBeGreaterThan(0);
    const listed = async () =>
      withTenant(orm, { tenantID: a1 }, async (em) => {
        const [r] = await em.execute<{ ids: string[]; stamp: string }[]>(
          `SELECT academy_ids::text[] AS ids, tenant_id::text AS stamp FROM org_site_hubs WHERE slug = ?`,
          [slug],
        );
        return { ids: (r?.ids ?? []).sort(), stamp: r?.stamp };
      });
    // a2 is outside the admin's reach: it stays listed.
    expect((await listed()).ids).toEqual([a1, a2].map((t) => fromPublicId("tenant", t)).sort());
    // The stamp is the academy the hub was first saved in and does not move on a later save.
    const first = (await listed()).stamp;
    expect(await code(save(owner, slug, [a2, a1]))).toBe("ok");
    expect((await listed()).stamp).toBe(first);
  });

  it("RLS: the row is visible only inside its organisation; fail-closed outside a tenant", async () => {
    const orm = await getOrm();
    const sql = `SELECT count(*)::int AS n FROM org_site_hubs WHERE slug = ?`;
    const count = (em: EntityManager) => em.execute<{ n: number }[]>(sql, [slug]);
    const own = await withTenant(orm, { tenantID: a3 }, count);
    expect(own[0]!.n).toBe(1);
    const foreign = await withTenant(orm, { tenantID: b1 }, count);
    expect(foreign[0]!.n).toBe(0);
    const outside = await withGlobal(orm, count);
    expect(outside[0]!.n).toBe(0);
    // Writing or deleting another organisation's row from b1 touches nothing (counted from RETURNING).
    const wrote = await withTenant(orm, { tenantID: b1 }, (em) =>
      em.execute<unknown[]>(
        `UPDATE org_site_hubs SET enabled = false WHERE slug = ? RETURNING 1 AS x`,
        [slug],
      ),
    );
    expect(wrote).toHaveLength(0);
    const deleted = await withTenant(orm, { tenantID: b1 }, (em) =>
      em.execute<unknown[]>(`DELETE FROM org_site_hubs WHERE slug = ? RETURNING 1 AS x`, [slug]),
    );
    expect(deleted).toHaveLength(0);
    // Control: the organisation's own academy does reach the row (the statement is not vacuous);
    // the policy lets an academy write a hub row only when it stamps itself on it.
    const own2 = await withTenant(orm, { tenantID: a3 }, (em) =>
      em.execute<unknown[]>(
        `UPDATE org_site_hubs SET tenant_id = ?::uuid WHERE slug = ? RETURNING 1 AS x`,
        [fromPublicId("tenant", a3), slug],
      ),
    );
    expect(own2).toHaveLength(1);
    const s = await tenancy.orgSiteHub({ id: orgId }, { authData: owner.auth });
    expect(s.enabled).toBe(true);
  });
});
