import { describe, expect, it } from "vitest";

import supportSettings from "./settings";
import {
  STEP_UP_ACTIONS_KEY,
  STEP_UP_ALWAYS,
  STEP_UP_OPTIONAL_ACTIONS,
  STEP_UP_OPTIONAL_CAPABILITY,
  stepUpActionsProblem,
  stepUpAsksFrom,
} from "./step-up-actions";

/* The operator step-up policy's pure rules (R1-108c, ACA-1051). */

describe("the step-up policy's list", () => {
  it("accepts an empty list and any set of known actions, each once", () => {
    expect(stepUpActionsProblem([])).toBeNull();
    expect(stepUpActionsProblem(["academyNote"])).toBeNull();
    expect(stepUpActionsProblem([...STEP_UP_OPTIONAL_ACTIONS])).toBeNull();
  });

  it("refuses what is not a list, an unknown action and a repeat", () => {
    expect(stepUpActionsProblem("academyNote")).toMatch(/list/);
    expect(stepUpActionsProblem(null)).toMatch(/list/);
    expect(stepUpActionsProblem(["academyNote", "suspend"])).toMatch(/choose from/);
    expect(stepUpActionsProblem([1])).toMatch(/choose from/);
    expect(stepUpActionsProblem(["ownerEmail", "ownerEmail"])).toMatch(/once/);
  });

  it("reads a broken value as every optional action asking (fail closed)", () => {
    expect([...stepUpAsksFrom(undefined)].sort()).toEqual([...STEP_UP_OPTIONAL_ACTIONS].sort());
    expect([...stepUpAsksFrom({ academyNote: true })].length).toBe(STEP_UP_OPTIONAL_ACTIONS.length);
    expect([...stepUpAsksFrom(["deadLetterRetry", "nope"])]).toEqual(["deadLetterRetry"]);
    expect(stepUpAsksFrom([]).size).toBe(0);
  });

  it("an always-asking write can never be listed as optional", () => {
    const always = new Set<string>(STEP_UP_ALWAYS.map((a) => a.id));
    for (const id of STEP_UP_OPTIONAL_ACTIONS) expect(always.has(id)).toBe(false);
    for (const id of STEP_UP_OPTIONAL_ACTIONS)
      expect(STEP_UP_OPTIONAL_CAPABILITY[id]).toBe("support");
  });
});

describe("the platform setting", () => {
  const def = (supportSettings as unknown as Record<string, unknown>)[STEP_UP_ACTIONS_KEY] as
    | {
        type: string;
        default: unknown;
        scopes: string[];
        operatorOnly?: boolean;
        validate?: (v: unknown) => string | null;
        ui?: { options?: { id: string }[] };
      }
    | undefined;

  it("is an operator-only platform list, empty by default, offering exactly the optional actions", () => {
    expect(def).toBeDefined();
    expect(def!.type).toBe("string[]");
    expect(def!.default).toEqual([]);
    expect(def!.scopes).toEqual(["platform"]);
    expect(def!.operatorOnly).toBe(true);
    expect(def!.ui?.options?.map((o) => o.id)).toEqual([...STEP_UP_OPTIONAL_ACTIONS]);
    expect(def!.validate?.(["academyNote"])).toBeNull();
    expect(def!.validate?.(["suspend"])).not.toBeNull();
  });
});
