import { beforeAll, describe, expect, it } from "vitest";
import { iam, marketing, people, scheduling, tenancy } from "~encore/clients";

import { fromPublicId, withGlobal, withTenant } from "@academorix/db";

import { authAs, grant } from "#lib/testing";
import { alreadyDone } from "../database/seeders/dev-seed-world.seeder";
import {
  DEMO_SEEDED_FLAG,
  DEMO_WORLD_FLAG,
  TEST_ACADEMY,
} from "../database/seeders/dev-seed.seeder";
import { TenantRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";

beforeAll(async () => {
  // `encore test` registers a Pub/Sub subscriber only once its module is imported. The seed's
  // guardians record their own consents (people.setConsents -> safety.recordOwnConsents), which
  // read safety's copy of the athlete and of the claimed guardian link: built by safety's
  // athlete-registered / guardian-linked subscribers (internal.ts) and its people / staff feeds
  // (wiring.ts), as demo-topup.test.ts and lib/seed/coverage.test.ts import them.
  await import("../../../../care/safety/src/modules/read_model/listeners/wiring.listener");
  await import("../../../../care/safety/src/modules/read_model/actions/internal.action");
});

describe("dev seed", () => {
  it("loads Elite, Ace and Dunes with memberships, grants and websites, and is re-runnable", async () => {
    const first = await tenancy.seed({});
    expect(first.tenants.map((t) => t.slug).sort()).toEqual(["ace", "dunes", "elite"]);
    expect(first.users.map((u) => u.email)).toContain("reem@elite.academy");
    // `grants` counts the grants THIS run added: 0 when another test file in the same database
    // (demo-topup.test.ts) seeded first, so the grants are counted through iam instead: the
    // seeded people hold more than five grants at Elite, whoever seeded first.
    const elite = first.tenants.find((t) => t.slug === "elite")!;
    const held = await Promise.all(
      first.users.map((u) => iam.resolve({ userID: u.userId, tenantID: elite.tenantId })),
    );
    expect(held.flatMap((r) => r.grants).length).toBeGreaterThan(5);
    expect(elite.nodes).toBeGreaterThan(5);

    // The demo world went through the services (teams, staff, athletes, sessions).
    expect(first.world).toMatchObject({ staff: 3, teams: 9 });
    expect(first.world!.athletes).toBeGreaterThan(30);
    expect(first.world!.sessions).toBeGreaterThan(5);
    // The e2e journeys' extras: athlete logins (Zain, adult Maya), today's sessions for the
    // U10s and Lina's swim squad, two registers and the desk's arrivals.
    expect(first.world).toMatchObject({
      athleteLogins: 2,
      todaySessions: 2,
      registers: 2,
      arrivals: 4,
    });
    for (const email of [
      "farah@elite.academy",
      "karim@elite.academy",
      "maya@elite.academy",
      "yasmin@ace.elite.academy",
      "sami@ace.elite.academy",
    ])
      expect(first.users.map((u) => u.email)).toContain(email);

    // Ace Tennis Club has its own admin and an adult athlete with a record and the `athlete`
    // role (CTO ruling 27 Nov); neither is a member of Elite.
    const aceTenant = first.tenants.find((t) => t.slug === "ace")!;
    const userOf = (email: string) => first.users.find((u) => u.email === email)!.userId;
    const yasmin = userOf("yasmin@ace.elite.academy");
    const sami = userOf("sami@ace.elite.academy");
    expect(
      (await iam.resolve({ userID: yasmin, tenantID: aceTenant.tenantId })).grants.map(
        (g) => g.role,
      ),
    ).toContain("admin");
    expect(
      (await iam.resolve({ userID: sami, tenantID: aceTenant.tenantId })).grants.map((g) => g.role),
    ).toContain("athlete");
    expect(await aceAthletes(aceTenant.tenantId)).toEqual(["Sami Nassar"]);

    const reem = first.users.find((u) => u.email === "reem@elite.academy")!;
    const r = await iam.resolve({ userID: reem.userId, tenantID: elite.tenantId });
    expect(r.grants.map((g) => g.role)).toContain("owner");
    expect(r.grantedPaths).toEqual(["elite"]);

    // X15: an athlete login holds the `athlete` role at the academy root, so its own Home
    // (people's self-read: `athletes.view` when self) answers instead of not_found.
    const zain = first.users.find((u) => u.email === "zain@student.elite.academy")!;
    const z = await iam.resolve({ userID: zain.userId, tenantID: elite.tenantId });
    expect(z.grants.map((g) => g.role)).toContain("athlete");
    expect(z.grantedPaths).toContain("elite");

    // Every seeded academy carries the demo flag: outside local / development it is the only
    // marker a re-run (or a reset) accepts, so without it staging re-runs seed nothing.
    const orm = await getOrm();
    const rows = await withGlobal(orm, (em) =>
      em.find(TenantRow, { id: { $in: first.tenants.map((t) => t.tenantId) } }),
    );
    for (const row of rows) expect(row.flags?.[DEMO_WORLD_FLAG]).toBe(true);

    // Every step ran: both academies are marked finished, so a re-run leaves them alone.
    for (const row of rows) expect(row.flags?.[DEMO_SEEDED_FLAG]).toBe(true);
    // Every academy's website is live from the backend (platform/service-kit/seed/site-seed.ts).
    expect(first.websites.map((x) => [x.slug, x.site, x.failures])).toEqual(
      ["elite", "ace", "dunes"].map((slug) => [slug, "published", []]),
    );
    await expectWebsites();

    // The demo organisation: Elite and Ace under one account named for the board's hub, Reem its
    // owner and Farah an admin, the hub saved and published at a free address (owner, 16 Nov 2026).
    expect(first.organization).toMatchObject({
      organization: "Horizon Sports Group",
      hub: "saved",
      slug: "horizon",
      failures: [],
    });
    const accountId = first.organization!.accountId!;
    const owned = await withGlobal(orm, (em) =>
      em.find(TenantRow, { accountId: accountId as never }),
    );
    expect(owned.map((t) => t.slug).sort()).toEqual(["ace", "elite"]);
    const asReem = authAs({
      tenantID: elite.tenantId,
      userID: reem.userId,
      name: "Reem Aziz",
      grants: [grant("owner", "elite")],
    });
    const hub = await tenancy.orgSiteHub({ id: accountId }, { authData: asReem });
    expect(hub).toMatchObject({
      organization: { name: "Horizon Sports Group" },
      enabled: true,
      slug: "horizon",
      mode: "hub",
      canEdit: true,
    });
    expect(hub.academies.map((a) => [a.listed, a.published])).toEqual([
      [true, true],
      [true, true],
    ]);
    const farah = first.users.find((u) => u.email === "farah@elite.academy")!;
    const asFarah = authAs({
      tenantID: elite.tenantId,
      userID: farah.userId,
      name: "Farah Al Nuaimi",
      grants: [grant("admin", "elite")],
    });
    expect((await tenancy.orgSiteHub({ id: accountId }, { authData: asFarah })).enabled).toBe(true);
    // A parent of the academy is not a member of the organisation: not found, no leak.
    const sara = first.users.find((u) => u.email === "sara@elite.academy")!;
    await expect(
      tenancy.orgSiteHub(
        { id: accountId },
        { authData: authAs({ tenantID: elite.tenantId, userID: sara.userId, name: "Sara" }) },
      ),
    ).rejects.toMatchObject({ code: "not_found" });

    // A finished Ace is topped up with what is missing: Yasmin's admin grant, revoked here, comes
    // back; nothing is added twice (one athlete record, one live grant per person and role).
    const aceOwner = {
      authData: authAs({ tenantID: aceTenant.tenantId, grants: [grant("owner", "ace")] }),
    };
    const yasminGrants = async () =>
      (await iam.listGrants({ limit: 100 }, aceOwner)).items.filter(
        (g) => g.subjectUserId === yasmin,
      );
    for (const g of await yasminGrants()) await iam.revokeGrant({ id: g.id }, aceOwner);
    expect(await yasminGrants()).toEqual([]);
    const again = await tenancy.seed({});
    expect(again.organization).toMatchObject({ hub: "saved", moved: [], accountId });
    expect(again.tenants.every((t) => !t.created)).toBe(true);
    // A second run changes nothing: the websites are left as they are.
    expect(again.websites.map((x) => [x.slug, x.site, x.failures])).toEqual(
      ["elite", "ace", "dunes"].map((slug) => [slug, "unchanged", []]),
    );
    expect(again.users.map((u) => u.userId).sort()).toEqual(
      first.users.map((u) => u.userId).sort(),
    );
    expect(await yasminGrants()).toHaveLength(1);
    expect(await aceAthletes(aceTenant.tenantId)).toEqual(["Sami Nassar"]);
    const aceGrants = (await iam.listGrants({ limit: 100 }, aceOwner)).items;
    expect(new Set(aceGrants.map((g) => `${g.subjectUserId}|${g.role}|${g.scopeId}`)).size).toBe(
      aceGrants.length,
    );

    // A run that died mid-way (the staging instance was replaced mid-seed, 2026-10-21) leaves
    // its academies unmarked, Ace missing a leaf node: the next plain run resumes them — the
    // node comes back, nothing of Elite's is added twice — and marks them finished.
    const ids = first.tenants.map((t) => t.tenantId);
    const ace = first.tenants.find((t) => t.slug === "ace")!;
    await withGlobal(orm, async (em) => {
      for (const row of await em.find(TenantRow, { id: { $in: ids } })) {
        const { [DEMO_SEEDED_FLAG]: _done, ...rest } = row.flags ?? {};
        row.flags = rest;
      }
      await em.flush();
    });
    const paths = (tenantID: string) =>
      withTenant(orm, { tenantID }, (em) =>
        em.execute<{ path: string }[]>(`SELECT path::text AS path FROM scopes ORDER BY path`),
      ).then((rs) => rs.map((x) => x.path));
    const aceBefore = await paths(ace.tenantId);
    const leaf = aceBefore.filter((p) => !aceBefore.some((q) => q.startsWith(`${p}.`))).at(-1)!;
    await withTenant(orm, { tenantID: ace.tenantId }, (em) =>
      em.execute(`DELETE FROM scopes WHERE path = ?::ltree`, [leaf], "run"),
    );
    expect(await paths(ace.tenantId)).not.toContain(leaf);
    const counts = await eliteCounts(elite.tenantId);

    const resumed = await tenancy.seed({});
    expect(resumed.tenants.every((t) => !t.created)).toBe(true);
    expect(await paths(ace.tenantId)).toEqual(aceBefore);
    expect(await eliteCounts(elite.tenantId)).toEqual(counts);
    const marked = await withGlobal(orm, (em) => em.find(TenantRow, { id: { $in: ids } }));
    for (const row of marked) expect(row.flags?.[DEMO_SEEDED_FLAG]).toBe(true);
  }, 600_000); // the demo world and three websites go through the services: allow for a loaded machine

  it("treats a write an earlier run already made as done", () => {
    expect(alreadyDone({ code: "already_exists", message: "x" })).toBe(true);
    expect(alreadyDone(new Error("This Idempotency-Key was used for a different request"))).toBe(
      true,
    );
    expect(alreadyDone({ code: "internal", message: "an internal error occurred" })).toBe(false);
  });
});

/** Each demo academy's public site, as the sites Worker reads it from its host. */
async function expectWebsites() {
  const host = (slug: string) => `${slug}.sites.academorix.test`;
  for (const [slug, locale, pages] of [
    [
      "elite",
      "en",
      [
        "/",
        "/programmes",
        "/timetable",
        "/camps",
        "/coaches",
        "/about",
        "/contact",
        "/branches",
        "/privacy",
        "/terms",
        "/news",
        "/results",
      ],
    ],
    ["ace", "en", ["/", "/programmes", "/contact", "/privacy", "/terms"]],
    [
      "dunes",
      "ar",
      ["/", "/programmes", "/timetable", "/coaches", "/about", "/contact", "/privacy", "/terms"],
    ],
  ] as const) {
    const site = await marketing.resolveSite({ host: host(slug), accept: "v2" });
    expect(site.renderer).toBe("v2");
    expect(site.academy.slug).toBe(slug);
    expect(site.academy.defaultLocale).toBe(locale);
    expect(site.site.pages.map((p) => p.path)).toEqual(expect.arrayContaining([...pages]));
    const data = await marketing.siteData({ host: host(slug) });
    const live = (kind: string) =>
      data.sections.filter((x) => x.kind === kind).flatMap((x) => x.items);
    expect(live("programmes").length, `${slug} programmes`).toBeGreaterThan(0);
    expect(live("trials").length, `${slug} trials`).toBeGreaterThan(0);
    expect(live("fees").length, `${slug} fees`).toBeGreaterThan(0);
    // Coaches show with their approved official photo (their own yes recorded).
    const coaches = live("coaches");
    expect(coaches.length, `${slug} coaches`).toBeGreaterThan(1);
    expect(coaches.every((c) => c.photo !== null && c.photo !== undefined)).toBe(true);
    // The timetable comes from the weekly series.
    expect(live("schedule").some((x) => (x.slots ?? []).length > 0)).toBe(true);
    // The app the site promotes: Elite's own store app (the add-on), the others the Academorix app.
    const app = (site.site as { app?: { which: string; academy: string | null } }).app;
    expect(app?.which, `${slug} app`).toBe(slug === "elite" ? "own" : "academorix");
    if (slug === "elite") expectEliteExtras(site, data);
  }
}

/** What only Elite's seeded site carries: the camps page blocks, the offers and the announcement bar. */
function expectEliteExtras(
  site: Awaited<ReturnType<typeof marketing.resolveSite>>,
  data: Awaited<ReturnType<typeof marketing.siteData>>,
) {
  // The wave 3f blocks on the camps page; the timetable PDF is a clean, public download.
  const camps = site.site.pages.find((p) => p.path === "/camps")!;
  const kinds = camps.sections.map((x) => x.kind);
  expect(kinds).toEqual(expect.arrayContaining(["openday", "video", "download", "map"]));
  const dl = camps.sections.find((x) => x.kind === "download") as { file?: { name: string } };
  expect(dl.file?.name).toBe("winter-camp-timetable.pdf");
  // Wave 3g: the fees section shows the sibling rule, a term offer and an early bird, and the
  // announcement bar points at the early bird while it runs. Check-out restricts every discount, so
  // the early bird (no code) covers no camp with an after price and the bar names no price.
  const fees = data.sections.find((x) => x.kind === "fees")!;
  expect(fees.offers?.map((o) => o.offer?.type)).toEqual(["sibling", "promotion", "early_bird"]);
  const early = fees.offers!.find((o) => o.offer?.type === "early_bird")!.offer!;
  expect(early.appliesTo.camps).toEqual([]);
  const bar = (site.site as { announcement: { offer?: string; text: { en: string } } | null })
    .announcement;
  expect(bar?.text.en).toMatch(/^Early bird: winter camp until \d+ \w+\.$/);
  expect(bar?.offer).toBe(fees.offers!.find((o) => o.offer?.type === "early_bird")!.key);
}

/** The names on Ace's athlete records. */
async function aceAthletes(tenantId: string): Promise<string[]> {
  const as = { authData: authAs({ tenantID: tenantId, grants: [grant("owner", "ace")] }) };
  const page = await people.listAthletes({ status: "all", limit: 100 }, as);
  return page.items.map((r) => `${r.athlete.firstName} ${r.athlete.lastName}`).sort();
}

/** Elite's records a resume must not duplicate. */
async function eliteCounts(tenantId: string) {
  const as = { authData: authAs({ tenantID: tenantId, grants: [grant("owner", "elite")] }) };
  const orm = await getOrm();
  const [staff] = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute<{ n: number }[]>(
      `SELECT (SELECT count(*) FROM structure_staff WHERE tenant_id = ?::uuid)::int
            + (SELECT count(*) FROM structure_seasons WHERE tenant_id = ?::uuid)::int AS n`,
      [fromPublicId("tenant", tenantId), fromPublicId("tenant", tenantId)],
    ),
  );
  const now = Date.now();
  const sessions = await scheduling.events(
    {
      from: new Date(now - 2 * 3_600_000).toISOString(),
      to: new Date(now + 22 * 86_400_000).toISOString(),
      view: "coach",
    },
    as,
  );
  let grants = 0;
  for (let cursor: string | undefined; ;) {
    const page = await iam.listGrants({ limit: 100, cursor }, as);
    grants += page.items.length;
    if (!page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return {
    staffAndSeasons: staff!.n,
    athletes: (await people.listAthletes({ status: "all", limit: 100 }, as)).total,
    sessions: sessions.items.length,
    grants,
  };
}

describe("staging test academy", () => {
  it("creates one clearly labelled academy, owned by the named operator, and only once", async () => {
    const first = await tenancy.seedTestAcademy({
      ownerEmail: "operator@test-academy.example",
      ownerName: "Test Operator",
    });
    expect(first).toMatchObject({ slug: TEST_ACADEMY.slug, created: true });
    const r = await iam.resolve({ userID: first.ownerUserId, tenantID: first.tenantId });
    expect(r.grants.map((g) => g.role)).toContain("owner");

    const again = await tenancy.seedTestAcademy({
      ownerEmail: "operator@test-academy.example",
      ownerName: "Test Operator",
    });
    expect(again).toMatchObject({ tenantId: first.tenantId, created: false });
    expect(TEST_ACADEMY.name).toMatch(/TEST ACADEMY/);
  });
});
