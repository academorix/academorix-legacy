import { ADD_ONS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { ADD_ON_CHIPS, codeCeiling, noteProblem, statusRefusal } from "./status-rule";

describe("status chips against the product code", () => {
  it("a chip that stands for an add-on that is not on sale can only be Coming", () => {
    for (const [key, id] of Object.entries(ADD_ON_CHIPS)) {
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

  it("the add-ons the owner said are Live have no code ceiling, so the Ops record can say Live before the price book does", () => {
    for (const slug of ["own-domain", "payroll-wps", "shop", "operations"])
      expect(codeCeiling(`/pricing/add-ons/${slug}`)).toBeNull();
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
