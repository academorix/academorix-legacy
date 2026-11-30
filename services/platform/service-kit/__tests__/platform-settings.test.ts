import { buildRegistry } from "@academorix/settings";
import { describe, expect, it } from "vitest";

import { DEFINITION_FILES } from "../../settings/src/modules/settings/functions/definitions.function";
import { boundedInteger } from "../platform-settings";

/* The six platform settings of the sites set (ACA-929, ACA-1104): scope, default and bounds. */

const registry = buildRegistry(DEFINITION_FILES);
const NO_PARENT = { parent: null };

const SIX = [
  { key: "identity.stepUp.codeMinutes", def: 10, min: 5, max: 15 },
  { key: "tenancy.domains.graceDays", def: 7, min: 1, max: 14 },
  { key: "tenancy.domains.watchDays", def: 14, min: 7, max: 30 },
  { key: "tenancy.domains.unknownFlagDays", def: 3, min: 1, max: 14 },
  { key: "people.leads.retentionMonths", def: 12, min: 1, max: 12 },
  { key: "marketing.website.connect.maxPendingPerShop", def: 5, min: 1, max: 20 },
] as const;

describe("the platform settings of the sites set", () => {
  for (const s of SIX) {
    it(`${s.key}: platform scope only, operators only, default ${s.def}, bounds ${s.min} to ${s.max}`, () => {
      const d = registry[s.key];
      expect(d, "registered").toBeTruthy();
      expect([...(d!.scopes as readonly string[])]).toEqual(["platform"]);
      expect(d!.operatorOnly).toBe(true);
      expect(d!.default).toBe(s.def);
      expect(d!.validate?.(s.def, NO_PARENT)).toBeNull();
      expect(d!.validate?.(s.min, NO_PARENT)).toBeNull();
      expect(d!.validate?.(s.max, NO_PARENT)).toBeNull();
      expect(d!.validate?.(s.min - 1, NO_PARENT)).not.toBeNull();
      expect(d!.validate?.(s.max + 1, NO_PARENT)).not.toBeNull();
      expect(d!.validate?.(s.def + 0.5, NO_PARENT)).not.toBeNull();
      expect(d!.validate?.("7", NO_PARENT)).not.toBeNull();
    });
  }
});

describe("boundedInteger", () => {
  it("keeps a whole number inside the bounds and falls back otherwise", () => {
    expect(boundedInteger(9, 10, 5, 15)).toBe(9);
    expect(boundedInteger(4, 10, 5, 15)).toBe(10);
    expect(boundedInteger(16, 10, 5, 15)).toBe(10);
    expect(boundedInteger(9.5, 10, 5, 15)).toBe(10);
    expect(boundedInteger("9", 10, 5, 15)).toBe(10);
    expect(boundedInteger(null, 10, 5, 15)).toBe(10);
    expect(boundedInteger(undefined, 10, 5, 15)).toBe(10);
  });
});
