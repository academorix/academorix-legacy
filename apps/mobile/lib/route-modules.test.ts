import { type MODULE_FLAGS, isModuleKey, moduleEnabled, PILOT_OFF_MODULES } from "@academorix/api";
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

  it("only the pilot-off modules are disabled in production (owner decisions 2026-11-14, 2026-11-15 and D2 of 2026-11-21)", () => {
    // The person registry and Footbar are not set up, the community waits for the owner's
    // signature, and decision D2 (ACA-2011) cut the Oryx pilot back: messaging, money, booking,
    // development, competition, enrolment and marketing are off by default. A module an
    // operator turns off per academy lands on the Coming soon screen too. When one of these goes
    // live, drop it from `PILOT_OFF_MODULES` and delete its redirect.
    const disabledModules = new Set<keyof typeof MODULE_FLAGS>();
    for (const [_prefix, key] of ROUTE_MODULES) {
      if (!moduleEnabled(key, "production")) {
        disabledModules.add(key);
      }
    }
    const mapped = new Set<string>(ROUTE_MODULES.map(([, key]) => key));
    expect([...disabledModules].sort()).toEqual(
      PILOT_OFF_MODULES.filter((key) => mapped.has(key)).sort(),
    );
    for (const key of ["community", "globalIds", "messages", "payments", "studio", "wearables"])
      expect(disabledModules.has(key as never), key).toBe(true);
  });

  it("for every enabled module, moduleForPath returns the key and does not redirect", () => {
    for (const [prefix, key] of ROUTE_MODULES.filter(([, k]) => moduleEnabled(k, "production"))) {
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

describe("the expense claim sheet", () => {
  it("is covered by the expenses module switch (follow-up 139)", () => {
    expect(moduleForPath("/staff/expense-new")).toBe("expenses");
  });
});
