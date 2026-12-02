import { describe, expect, it } from "vitest";

import {
  aboveCeiling,
  API_KEY_GROUPS,
  apiKeyCeiling,
  apiKeyGrants,
  isReadPermission,
  keyAllows,
  resolvePermissions,
  validateApiKeyPermissions,
  type AcademorixGrant,
} from "../academy";

/* Scoped API keys (row 20.30): a key never holds more than its creator, inside its scope. */

const owner: AcademorixGrant = { id: "g1", subjectId: "u1", role: "owner", scopePath: "root" };
const coach: AcademorixGrant = {
  id: "g2",
  subjectId: "u1",
  role: "coach",
  scopePath: "root.org.dubai.u12",
};

describe("api key permissions", () => {
  it("names groups by stable ids and validates input", () => {
    expect(API_KEY_GROUPS.some((g) => g.id === "athletes")).toBe(true);
    expect(API_KEY_GROUPS.some((g) => g.id === "users_access")).toBe(true);
    expect(validateApiKeyPermissions({ athletes: "read" })).toEqual([]);
    expect(validateApiKeyPermissions({ nope: "read", athletes: "admin" })).toHaveLength(2);
  });

  it("read keeps only view/read permissions; restricted never reach a key", () => {
    expect(isReadPermission("athletes.view")).toBe(true);
    expect(isReadPermission("athletes.edit")).toBe(false);
    expect(keyAllows("athletes.view", { athletes: "read" })).toBe(true);
    expect(keyAllows("athletes.edit", { athletes: "read" })).toBe(false);
    expect(keyAllows("athletes.edit", { athletes: "full" })).toBe(true);
    expect(keyAllows("teams.view", { athletes: "full" })).toBe(false);
    expect(keyAllows("audit.reveal_pii", { users_access: "full" })).toBe(false);
  });

  it("narrows the creator's grants to the key's scope and groups", () => {
    const grants = apiKeyGrants([owner], {
      scopePath: "root.org.dubai",
      permissions: { athletes: "read" },
    });
    expect(grants.every((g) => g.scopePath === "root.org.dubai")).toBe(true);
    const inside = resolvePermissions(grants, "root.org.dubai.u12");
    expect(inside.has("athletes.view")).toBe(true);
    expect(inside.has("athletes.edit")).toBe(false);
    expect(inside.has("teams.view")).toBe(false);
    // Outside the key's scope: nothing, even though the creator owns the academy.
    expect(resolvePermissions(grants, "root.org.abudhabi").has("athletes.view")).toBe(false);
  });

  it("never widens a grant below the key's scope, and keeps role conditions", () => {
    const grants = apiKeyGrants([coach], {
      scopePath: "root",
      permissions: { athletes: "full", teams_scheduling: "full" },
    });
    expect(grants.every((g) => g.scopePath === "root.org.dubai.u12")).toBe(true);
    const asCoach = resolvePermissions([coach], "root.org.dubai.u12");
    const asKey = resolvePermissions(grants, "root.org.dubai.u12");
    for (const p of asKey.unconditional) expect(asCoach.has(p)).toBe(true);
    for (const p of asKey.conditional.keys()) expect(asCoach.mayHave(p)).toBe(true);
  });

  it("drops grants on a sibling branch", () => {
    expect(
      apiKeyGrants([coach], { scopePath: "root.org.abudhabi", permissions: { athletes: "full" } }),
    ).toEqual([]);
  });

  it("caps requested levels at the creator's own", () => {
    const ceiling = apiKeyCeiling([coach], "root.org.dubai.u12");
    expect(ceiling.finance).toBeUndefined();
    expect(aboveCeiling({ finance: "read" }, ceiling)).toEqual(["finance"]);
    expect(aboveCeiling({}, ceiling)).toEqual([]);
    const ownerCeiling = apiKeyCeiling([owner], "root");
    expect(ownerCeiling.athletes).toBe("full");
    expect(aboveCeiling({ athletes: "full", finance: "read" }, ownerCeiling)).toEqual([]);
  });
});
