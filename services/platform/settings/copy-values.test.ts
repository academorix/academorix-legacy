import { describe, expect, it } from "vitest";

import { copyableKeys } from "./internal";
import { REGISTRY } from "./registry";

/*
 * Sandbox → live settings copy (row 20.28): only plain academy-scope keys are copyable. Secrets,
 * pii, operator-only and per-user keys never move.
 */
describe("copyableKeys", () => {
  const keys = copyableKeys();

  it("holds public academy-scope keys only", () => {
    expect(keys.length).toBeGreaterThan(0);
    for (const k of keys) {
      const d = REGISTRY[k]!;
      expect(d.sensitivity).toBe("public");
      expect(d.scopes).toContain("tenant");
      expect(d.operatorOnly).toBeFalsy();
    }
  });

  it("never includes a secret or provider credential key", () => {
    for (const d of Object.values(REGISTRY))
      if (d.sensitivity !== "public") expect(keys).not.toContain(d.key);
  });
});
