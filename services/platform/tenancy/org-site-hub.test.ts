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
import { identity, marketing, tenancy } from "~encore/clients";

import { authAs, idem, testSlug } from "../../lib/testing";
import { getOrm as marketingOrm } from "../../comms/marketing/orm";
import { getOrm } from "./orm";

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
    // RLS hides the row from every other organisation (the slug lookup policy, migration 49).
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
    // Writing another organisation's row from b1 is refused by the policy.
    const wrote = await withTenant(orm, { tenantID: b1 }, (em) =>
      em.execute(`UPDATE org_site_hubs SET enabled = false WHERE slug = ?`, [slug]),
    );
    expect((wrote as unknown as { affectedRows?: number }).affectedRows ?? 0).toBe(0);
    const s = await tenancy.orgSiteHub({ id: orgId }, { authData: owner.auth });
    expect(s.enabled).toBe(true);
  });
});
