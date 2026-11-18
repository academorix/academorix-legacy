import { type MODULE_FLAGS, isModuleKey, moduleEnabled } from "@academorix/api";
import { describe, expect, it } from "vitest";

import { moduleForPath, ROUTE_MODULES } from "./route-modules";

describe("ROUTE_MODULES", () => {
  it("every module key in ROUTE_MODULES is a key of MODULE_FLAGS", () => {
    for (const [_prefix, key] of ROUTE_MODULES) {
      expect(isModuleKey(key)).toBe(true);
    }
  });

  it("no prefix appears twice, and more specific prefixes are listed before shorter ones", () => {
    const seen = new Set<string>();
    for (const [prefix, _key] of ROUTE_MODULES) {
      expect(seen.has(prefix)).toBe(false);
      seen.add(prefix);
    }

    // Check ordering: if prefix A is a prefix of prefix B, then B must appear before A
    const misordered: string[] = [];
    for (let i = 0; i < ROUTE_MODULES.length; i++) {
      const [prefixA] = ROUTE_MODULES[i]!;
      for (let j = i + 1; j < ROUTE_MODULES.length; j++) {
        const [prefixB] = ROUTE_MODULES[j]!;
        // If B starts with A + "/", then B is more specific and should appear BEFORE A
        // Since i < j, A appears before B, so this would be wrong
        if (prefixB.startsWith(`${prefixA}/`)) {
          misordered.push(
            `More specific prefix ${prefixB} appears after shorter prefix ${prefixA}`,
          );
        }
      }
    }
    expect(misordered).toEqual([]);
  });

  it("only globalIds, wearables and community are disabled in production (owner decisions 2026-11-14 and 2026-11-15)", () => {
    // The person registry and Footbar are not set up, and the community waits for the owner's
    // signature on its privacy assessment. Every other module is on from launch. A module an
    // operator turns off per academy lands on the Coming soon screen too. When one of these goes
    // live, drop it here and delete its redirect.
    const disabledModules = new Set<keyof typeof MODULE_FLAGS>();
    for (const [_prefix, key] of ROUTE_MODULES) {
      if (!moduleEnabled(key, "production")) {
        disabledModules.add(key);
      }
    }
    expect([...disabledModules].sort()).toEqual(["community", "globalIds", "wearables"]);
  });

  it("for every enabled module, moduleForPath returns the key and does not redirect", () => {
    const enabled = ROUTE_MODULES.filter(([_prefix, key]) => moduleEnabled(key, "production"));
    expect(enabled.length).toBeGreaterThan(0);
    for (const [prefix, key] of enabled) {
      // Direct path matches
      expect(moduleForPath(prefix)).toBe(key);
      // Subpath also matches
      expect(moduleForPath(`${prefix}/x`)).toBe(key);
      // Module is enabled in production
      expect(moduleEnabled(key, "production")).toBe(true);
    }
  });

  it("globalIds path returns globalIds, and the escape hatch works", () => {
    expect(moduleForPath("/academorix-id/lnk_1")).toBe("globalIds");
    expect(moduleEnabled("globalIds", "production", { on: "globalIds" })).toBe(true);
    expect(moduleEnabled("globalIds", "production", { off: "globalIds" })).toBe(false);
  });

  it("paths with no module mapping return null", () => {
    expect(moduleForPath("/coach")).toBe(null);
    expect(moduleForPath("/")).toBe(null);
  });
});
