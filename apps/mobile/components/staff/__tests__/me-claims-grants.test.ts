import { describe, expect, it } from "vitest";

import { claimGrants, meClaimsScope } from "../me-claims-model";

describe("own or all is decided at any scope, as the server does (MV7)", () => {
  // Mixed grants: expenses.submit here (the active scope), expenses.view at another scope.
  const mixed = (permission: string, scope: unknown) =>
    scope === null ? true : permission === "expenses.submit";

  it("reading the grants at the active scope alone would call a colleague's claims 'Your expense claims'", () => {
    const activeOnly = {
      canView: mixed("expenses.view", "active"),
      canSubmit: mixed("expenses.submit", "active"),
    };
    expect(meClaimsScope({ ...activeOnly, moduleOn: true })).toBe("own");
  });

  it("reading both at any scope sees the view grant elsewhere and hides the block", () => {
    const g = claimGrants((p, s) => mixed(p, s));
    expect(g).toEqual({ canView: true, canSubmit: true });
    expect(meClaimsScope({ ...g, moduleOn: true })).toBe("hidden");
  });

  it("a member who can only submit, at any scope, still sees their own claims", () => {
    const onlySubmit = (p: string) => p === "expenses.submit";
    const g = claimGrants((p) => onlySubmit(p));
    expect(meClaimsScope({ ...g, moduleOn: true })).toBe("own");
  });
});
