import { describe, expect, it } from "vitest";

import { checkValue, type ValidateContext } from "@academorix/settings";

import definitions from "../functions/settings.function";

/*
 * UI dismissal keys (spec 049, Requirement 1.4): user-scope booleans and string[]
 * for console UI states. No Encore primitives, no database.
 */

const NO_PARENT: ValidateContext = { parent: null };

describe("ui.onboardingChecklist.dismissed", () => {
  const def = definitions["ui.onboardingChecklist.dismissed"];

  it("is a boolean with default false", () => {
    expect(def.type).toBe("boolean");
    expect(def.default).toBe(false);
    expect(def.scopes).toEqual(["user"]);
    expect(def.sensitivity).toBe("public");
    expect(def.perTenantUser).toBe(true);
  });

  it("accepts a boolean value", () => {
    expect(checkValue(def, true)).toBeNull();
    expect(checkValue(def, false)).toBeNull();
  });

  it("refuses a string", () => {
    expect(checkValue(def, "yes")).toBe("must be true or false");
  });
});

describe("ui.supportNotice.dismissed", () => {
  const def = definitions["ui.supportNotice.dismissed"];

  it("is a string[] with default empty array", () => {
    expect(def.type).toBe("string[]");
    expect(def.default).toEqual([]);
    expect(def.scopes).toEqual(["user"]);
    expect(def.sensitivity).toBe("public");
    expect(def.perTenantUser).toBe(true);
  });

  it("validates at most 20 items", () => {
    const twenty = Array.from({ length: 20 }, (_, i) => `id_${i}`);
    expect(def.validate?.(twenty, NO_PARENT)).toBeNull();
    const twentyOne = Array.from({ length: 21 }, (_, i) => `id_${i}`);
    expect(def.validate?.(twentyOne, NO_PARENT)).toBe("at most 20 short ids");
  });

  it("validates each item is a non-empty string up to 64 chars", () => {
    expect(def.validate?.([""], NO_PARENT)).toBe("at most 20 short ids");
    expect(def.validate?.(["a".repeat(65)], NO_PARENT)).toBe("at most 20 short ids");
    expect(def.validate?.(["valid", ""], NO_PARENT)).toBe("at most 20 short ids");
  });

  it("accepts a valid array", () => {
    expect(def.validate?.(["sgr_a"], NO_PARENT)).toBeNull();
    expect(def.validate?.(["id1", "id2", "id3"], NO_PARENT)).toBeNull();
    const max = Array.from({ length: 20 }, (_, i) => `x_${i}`);
    expect(def.validate?.(max, NO_PARENT)).toBeNull();
  });
});

// spec 057 V.24: the member's reduce-motion and haptics overrides (mobile only).
describe("appearance.reduceMotion and appearance.haptics", () => {
  const motion = definitions["appearance.reduceMotion"];
  const haptics = definitions["appearance.haptics"];

  it("are member-only mobile keys that follow the device by default", () => {
    expect(motion.default).toBe("system");
    expect(haptics.default).toBe(true);
    for (const def of [motion, haptics]) {
      expect(def.scopes).toEqual(["user"]);
      expect(def.surfaces).toEqual(["mobile"]);
      expect(def.sensitivity).toBe("public");
    }
  });

  it("accept only their own values", () => {
    for (const v of ["system", "reduce", "full"]) expect(checkValue(motion, v)).toBeNull();
    expect(checkValue(motion, "always")).toBe("is not an allowed option");
    expect(checkValue(haptics, false)).toBeNull();
    expect(checkValue(haptics, "off")).toBe("must be true or false");
  });
});
