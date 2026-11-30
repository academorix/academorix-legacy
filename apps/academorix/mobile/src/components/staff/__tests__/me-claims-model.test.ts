import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { meClaimsScope, ownClaims } from "../me-claims-model";

const rows = [
  { id: "a", submittedByName: "Sara Hassan" },
  { id: "b", submittedByName: "Sara Hassan" },
];

describe("Me tab claims (M9: the server says whose, never a name match)", () => {
  it("shows the claims of a read the server limits to the caller", () => {
    const scope = meClaimsScope({ canView: false, canSubmit: true, moduleOn: true });
    expect(scope).toBe("own");
    expect(ownClaims(rows, scope)).toHaveLength(2);
  });

  it("hides the block for an academy-wide read: two people with one name never see each other's", () => {
    const scope = meClaimsScope({ canView: true, canSubmit: true, moduleOn: true });
    expect(scope).toBe("hidden");
    expect(ownClaims(rows, scope)).toEqual([]);
  });

  it("hides the block with the module off or without the submit grant", () => {
    expect(meClaimsScope({ canView: false, canSubmit: true, moduleOn: false })).toBe("hidden");
    expect(meClaimsScope({ canView: false, canSubmit: false, moduleOn: true })).toBe("hidden");
  });

  it("the card no longer matches by display name", () => {
    const src = readFileSync(resolve(__dirname, "..", "me-claims.tsx"), "utf8");
    expect(src).not.toContain("submittedByName");
    expect(src).not.toContain("claimsOf");
    expect(src).toContain("ownClaims(q.data, scope)");
  });
});

describe("the card reads both claim grants at any scope (MV7)", () => {
  it("me-claims.tsx reads expenses.view and expenses.submit with scope null", () => {
    const src = readFileSync(resolve(__dirname, "..", "me-claims.tsx"), "utf8");
    expect(src).toContain('useCan("expenses.view", null)');
    expect(src).toContain('useCan("expenses.submit", null)');
  });
});
