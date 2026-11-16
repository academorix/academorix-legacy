import { ADD_ONS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  ADD_ON_CHIPS,
  OWNER_LIVE_OVERRIDES,
  codeCeiling,
  noteProblem,
  staleOverrides,
  statusRefusal,
} from "./status-rule";

describe("status chips against the product code", () => {
  it("a chip that stands for an add-on that is not on sale can only be Coming", () => {
    for (const [key, id] of Object.entries(ADD_ON_CHIPS)) {
      // The owner's explicit overrides are tested below; the ceiling is about the rest.
      if (key in OWNER_LIVE_OVERRIDES) continue;
      const notBuilt =
        ADD_ONS[id].launchState === "soon" || ADD_ONS[id].launchState === "after_launch";
      expect(codeCeiling(key)).toBe(notBuilt ? "coming" : null);
      if (notBuilt) {
        expect(statusRefusal(key, "live")).toContain("not built");
        expect(statusRefusal(key, "beta_invite")).not.toBeNull();
        expect(statusRefusal(key, "coming")).toBeNull();
      }
    }
    // The current catalogue has at least one such chip, so the rule is exercised.
    expect(Object.keys(ADD_ON_CHIPS).some((k) => codeCeiling(k) === "coming")).toBe(true);
  });

  it("a key with no evidence in code has no ceiling: the operator decides", () => {
    expect(codeCeiling("/product/shop")).toBeNull();
    expect(statusRefusal("/product/shop", "live")).toBeNull();
    expect(statusRefusal("/oversight", "beta_invite")).toBeNull();
  });

  it("the add-ons the owner said are Live are an explicit override the ceiling honours", () => {
    for (const slug of ["own-domain", "payroll-wps", "shop", "operations"]) {
      const key = `/pricing/add-ons/${slug}`;
      expect(OWNER_LIVE_OVERRIDES[key], key).toBeDefined();
      expect(codeCeiling(key)).toBeNull();
      expect(statusRefusal(key, "live")).toBeNull();
    }
    // The two the code knows are mapped, so the override is visibly against a "soon" add-on.
    expect(ADD_ON_CHIPS["/pricing/add-ons/own-domain"]).toBe("own_domain");
    expect(ADD_ON_CHIPS["/pricing/add-ons/payroll-wps"]).toBe("payroll");
    const overridden = Object.keys(ADD_ON_CHIPS).filter((k) => k in OWNER_LIVE_OVERRIDES);
    expect(overridden.map((k) => ADD_ONS[ADD_ON_CHIPS[k]!].launchState)).not.toContain("live");
  });

  it("an override is deleted once the code sells the add-on (the build lane flipped launchState)", () => {
    expect(staleOverrides(), "delete these entries from OWNER_LIVE_OVERRIDES").toEqual([]);
  });

  it("notes are per language, short text", () => {
    expect(noteProblem(undefined)).toBeNull();
    expect(noteProblem({ en: "Opens in the spring" })).toBeNull();
    expect(noteProblem({ de: "x" })).toContain("not a language");
    expect(noteProblem({ en: "x".repeat(201) })).toContain("at most 200");
    expect(noteProblem("text")).not.toBeNull();
    expect(noteProblem([])).not.toBeNull();
  });
});
