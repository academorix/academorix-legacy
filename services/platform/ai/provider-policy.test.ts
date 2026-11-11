import { describe, expect, it } from "vitest";

import { effectiveProvider, selectableProviders } from "./provider-policy";

const AI_PROVIDERS = ["bedrock", "anthropic"] as const; // config.ts, without Encore

describe("provider policy (DPIA C12)", () => {
  it("runs an academy still set to Anthropic on Bedrock while Anthropic is not allowed", () => {
    expect(effectiveProvider("anthropic", false)).toBe("bedrock");
    expect(effectiveProvider("bedrock", false)).toBe("bedrock");
    expect(effectiveProvider(null, false)).toBe("bedrock");
  });

  it("keeps the academy's choice once the operator allows Anthropic", () => {
    expect(effectiveProvider("anthropic", true)).toBe("anthropic");
    expect(effectiveProvider("bedrock", true)).toBe("bedrock");
  });

  it("offers Anthropic only when allowed", () => {
    expect(selectableProviders(AI_PROVIDERS, false)).toEqual(["bedrock"]);
    expect(selectableProviders(AI_PROVIDERS, true)).toEqual(["bedrock", "anthropic"]);
  });
});
