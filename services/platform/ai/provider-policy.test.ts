import { describe, expect, it } from "vitest";

import { effectiveProvider, flagOnFromStore, selectableProviders } from "./provider-policy";

const AI_PROVIDERS = ["bedrock", "anthropic"] as const; // config.ts, without Encore

describe("provider policy (owner decision: the Claude API at launch)", () => {
  it("runs an academy stored as Bedrock on the Claude API while Bedrock is not allowed", () => {
    expect(effectiveProvider("bedrock", false)).toBe("anthropic");
    expect(effectiveProvider("anthropic", false)).toBe("anthropic");
    expect(effectiveProvider(null, false)).toBe("anthropic");
  });

  it("keeps the academy's choice once the operator allows Bedrock", () => {
    expect(effectiveProvider("bedrock", true)).toBe("bedrock");
    expect(effectiveProvider("anthropic", true)).toBe("anthropic");
  });

  it("offers Bedrock only when allowed", () => {
    expect(selectableProviders(AI_PROVIDERS, false)).toEqual(["anthropic"]);
    expect(selectableProviders(AI_PROVIDERS, true)).toEqual(["bedrock", "anthropic"]);
  });
});

describe("operator flags fail closed (review F2)", () => {
  it("is on only when the flag store answered on", () => {
    expect(flagOnFromStore({ on: true, source: "store" })).toBe(true);
    expect(flagOnFromStore({ on: false, source: "store" })).toBe(false);
    // The store could not be read: a catalogue default (on for ai.engine in development) is not trusted.
    expect(flagOnFromStore({ on: true, source: "defaults" })).toBe(false);
    expect(flagOnFromStore({ on: true })).toBe(false);
  });
});
