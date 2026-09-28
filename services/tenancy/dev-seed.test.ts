import { describe, expect, it } from "vitest";
import { iam, tenancy } from "~encore/clients";

describe("dev seed", () => {
  it("loads Elite + Ace with memberships and grants, and is re-runnable", async () => {
    const first = await tenancy.seed({});
    expect(first.tenants.map((t) => t.slug).sort()).toEqual(["ace", "elite"]);
    expect(first.users.map((u) => u.email)).toContain("reem@elite.academy");
    expect(first.grants).toBeGreaterThan(5);
    const elite = first.tenants.find((t) => t.slug === "elite")!;
    expect(elite.nodes).toBeGreaterThan(5);

    const reem = first.users.find((u) => u.email === "reem@elite.academy")!;
    const r = await iam.resolve({ userID: reem.userId, tenantID: elite.tenantId });
    expect(r.grants.map((g) => g.role)).toContain("owner");
    expect(r.grantedPaths).toEqual(["elite"]);

    const again = await tenancy.seed({});
    expect(again.tenants.every((t) => !t.created)).toBe(true);
    expect(again.users.map((u) => u.userId).sort()).toEqual(
      first.users.map((u) => u.userId).sort(),
    );
  });
});
