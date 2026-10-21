import { describe, expect, it } from "vitest";
import { iam, tenancy } from "~encore/clients";

import { withGlobal } from "@academorix/db";

import { DEMO_WORLD_FLAG, TEST_ACADEMY } from "./dev-seed";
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
    for (const email of ["farah@elite.academy", "karim@elite.academy", "maya@elite.academy"])
      expect(first.users.map((u) => u.email)).toContain(email);

    const reem = first.users.find((u) => u.email === "reem@elite.academy")!;
    const r = await iam.resolve({ userID: reem.userId, tenantID: elite.tenantId });
    expect(r.grants.map((g) => g.role)).toContain("owner");
    expect(r.grantedPaths).toEqual(["elite"]);

    // Every seeded academy carries the demo flag: outside local / development it is the only
    // marker a re-run (or a reset) accepts, so without it staging re-runs seed nothing.
    const orm = await getOrm();
    const rows = await withGlobal(orm, (em) =>
      em.find(TenantRow, { id: { $in: first.tenants.map((t) => t.tenantId) } }),
    );
    for (const row of rows) expect(row.flags?.[DEMO_WORLD_FLAG]).toBe(true);

    const again = await tenancy.seed({});
    expect(again.tenants.every((t) => !t.created)).toBe(true);
    expect(again.users.map((u) => u.userId).sort()).toEqual(
      first.users.map((u) => u.userId).sort(),
    );
  }, 180_000); // the demo world goes through the services: allow for a loaded machine
});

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
