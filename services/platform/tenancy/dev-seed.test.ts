import { describe, expect, it } from "vitest";
import { iam, people, tenancy } from "~encore/clients";

import { authAs } from "../../lib/synthetic-auth";

import { TEST_ACADEMY } from "./dev-seed";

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

    // Spec 052: the demo guardians accepted their family invites, so their links are active
    // and a parent sees their children (no pending_claim left behind).
    expect(first.world!.familyClaims).toBeGreaterThan(10);
    expect(first.world!.skipped.filter((x) => x.startsWith("claim "))).toEqual([]);
    const sara = first.users.find((u) => u.email === "sara@elite.academy")!;
    const fam = await people.family({
      authData: authAs({ tenantID: elite.tenantId, userID: sara.userId, name: "Sara" }),
    });
    expect(fam.children.length).toBeGreaterThan(0);

    // An athlete login holds the athlete role, so Zain can open his own profile.
    const zain = first.users.find((u) => u.email === "zain@student.elite.academy")!;
    const z = await iam.resolve({ userID: zain.userId, tenantID: elite.tenantId });
    expect(z.grants.map((g) => g.role)).toContain("athlete");

    const reem = first.users.find((u) => u.email === "reem@elite.academy")!;
    const r = await iam.resolve({ userID: reem.userId, tenantID: elite.tenantId });
    expect(r.grants.map((g) => g.role)).toContain("owner");
    expect(r.grantedPaths).toEqual(["elite"]);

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
