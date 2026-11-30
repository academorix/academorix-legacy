import { ADD_ONS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  ADD_ON_CHIPS,
  codeCeiling,
  noteProblem,
  statusRefusal,
} from "../functions/status-rule.function";

/** The price book with one add-on set back to a state, to prove the rule on pure inputs. */
const withState = (id: keyof typeof ADD_ONS, launchState: string) =>
  ({
    ...ADD_ONS,
    [id]: { ...ADD_ONS[id], launchState },
  }) as unknown as Parameters<typeof codeCeiling>[1];

describe("status chips against the product code", () => {
  it("every add-on is Live in the price book, so no add-on chip has a ceiling (ACA-1542)", () => {
    for (const key of Object.keys(ADD_ON_CHIPS)) {
      expect(codeCeiling(key), key).toBeNull();
      expect(statusRefusal(key, "live"), key).toBeNull();
    }
  });

  it("a chip that stands for an add-on that is not on sale can only be Coming", () => {
    for (const state of ["soon", "after_launch"]) {
      for (const [key, id] of Object.entries(ADD_ON_CHIPS)) {
        const book = withState(id, state);
        expect(codeCeiling(key, book)).toBe("coming");
        expect(statusRefusal(key, "live", book)).toContain("not built");
        expect(statusRefusal(key, "beta_invite", book)).not.toBeNull();
        expect(statusRefusal(key, "coming", book)).toBeNull();
      }
    }
  });

  it("a key with no evidence in code has no ceiling: the operator decides", () => {
    expect(codeCeiling("/product/shop")).toBeNull();
    expect(statusRefusal("/product/shop", "live")).toBeNull();
    expect(statusRefusal("/oversight", "beta_invite")).toBeNull();
  });

  it("the ten sport AI and analysis topic chips (Live by migration 7) have no ceiling, so Live is allowed", () => {
    for (const sport of [
      "athletics",
      "basketball",
      "football",
      "gymnastics",
      "handball",
      "karate",
      "padel",
      "swimming",
      "tennis",
      "volleyball",
    ]) {
      const key = `/sports/${sport}#ai-and-analysis`;
      expect(codeCeiling(key), key).toBeNull();
      expect(statusRefusal(key, "live"), key).toBeNull();
    }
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
