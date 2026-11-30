import { describe, expect, it } from "vitest";

import { copyableKeys } from "../actions/internal.action";
import { REGISTRY } from "../services/registry.service";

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
      expect(d.writtenBy).toBeFalsy();
    }
  });

  it("never copies a key its module writes through its own endpoint (the AI switch, notice)", () => {
    expect(keys).not.toContain("ai.enabled");
    expect(keys).not.toContain("ai.noticeAccepted");
  });

  it("never includes a secret or provider credential key", () => {
    const notPublic = Object.values(REGISTRY)
      .filter((d) => d.sensitivity !== "public")
      .map((d) => d.key);
    expect(keys.filter((k) => notPublic.includes(k))).toEqual([]);
  });
});
