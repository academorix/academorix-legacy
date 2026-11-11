import { describe, expect, it } from "vitest";

import { pickModel, smallModelFlag, tierOf } from "./routing";

/*
 * Model routing (docs/plans/ai-assistant-phases-2026-11-11.md item 8): the engine, not the
 * product, picks the model, and the small tier exists only while the operator's flag is on.
 */

const main = "claude-sonnet-5-5";
const small = "claude-haiku-5-5";

describe("pickModel", () => {
  it("routing off: a small-tier request runs on the main model, as before", () => {
    expect(pickModel({ tier: "small", routingOn: false, mainId: main, smallId: small })).toEqual({
      modelId: main,
      tier: "main",
    });
  });

  it("routing on: the small tier runs on the small model; main stays main", () => {
    expect(pickModel({ tier: "small", routingOn: true, mainId: main, smallId: small })).toEqual({
      modelId: small,
      tier: "small",
    });
    expect(pickModel({ tier: "main", routingOn: true, mainId: main, smallId: small })).toEqual({
      modelId: main,
      tier: "main",
    });
  });

  it("an empty or malformed small model id falls back to the main model", () => {
    for (const smallId of ["", "  ", "Claude Haiku", "x"])
      expect(pickModel({ tier: "small", routingOn: true, mainId: main, smallId }).modelId).toBe(
        main,
      );
  });

  it("reads the tier strictly and names each provider's small-model flag", () => {
    expect(tierOf("small")).toBe("small");
    for (const v of ["SMALL", "main", "", undefined, null, 1]) expect(tierOf(v)).toBe("main");
    expect(smallModelFlag("anthropic")).toBe("ai.anthropic.smallModel");
    expect(smallModelFlag("bedrock")).toBe("ai.bedrock.smallModel");
  });
});
