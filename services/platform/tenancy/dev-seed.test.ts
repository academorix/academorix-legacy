import { describe, expect, it } from "vitest";
import { iam, people, scheduling, tenancy } from "~encore/clients";

import { fromPublicId, withGlobal, withTenant } from "@academorix/db";

import { authAs, grant } from "../../lib/testing";
import { alreadyDone } from "./dev-seed-world";
import { DEMO_SEEDED_FLAG, DEMO_WORLD_FLAG, TEST_ACADEMY } from "./dev-seed";
import { TenantRow } from "./entities";
import { getOrm } from "./orm";

describe("dev seed", () => {
  it("loads Elite + Ace with memberships and grants, and is re-runnable", async () => {
    const first = await tenancy.seed({});
    expect(first.tenants.map((t) => t.slug).sort()).toEqual(["ace", "elite"]);
    expect(first.users.map((u) => u.email)).toContain("reem@elite.academy");
    expect(first.grants).toBeGreaterThan(5);
    const elite = first.tenants.find((t) => t.slug === "elite")!;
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
    expect(again.tenants.every((t) => !t.created)).toBe(true);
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
  }, 360_000); // the demo world goes through the services: allow for a loaded machine

  it("treats a write an earlier run already made as done", () => {
    expect(alreadyDone({ code: "already_exists", message: "x" })).toBe(true);
    expect(alreadyDone(new Error("This Idempotency-Key was used for a different request"))).toBe(
      true,
    );
    expect(alreadyDone({ code: "internal", message: "an internal error occurred" })).toBe(false);
  });
});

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
