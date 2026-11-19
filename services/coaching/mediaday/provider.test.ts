import { PORTRAIT_METHOD, PORTRAIT_PROVIDER_ALLOW } from "@academorix/domain";
import { afterEach, describe, expect, it } from "vitest";

import { PORTRAIT_FAILURE_CODES, isRetryableFailure } from "./failure";
import { _setPortraitProvider, portraitProvider } from "./provider";

const input = {
  reference: { mime: "image/png", bytes: new Uint8Array([1, 2, 3]) },
  kit: [{ mime: "image/png", bytes: new Uint8Array([4]) }],
  method: PORTRAIT_METHOD,
};

afterEach(() => _setPortraitProvider(null));

describe("the portrait provider registry", () => {
  it("allows only the local fake today", () => {
    expect([...PORTRAIT_PROVIDER_ALLOW]).toEqual(["fake"]);
    expect(portraitProvider("fake").key).toBe("fake");
  });

  it("refuses every other provider name with mediaday_provider_not_allowed", () => {
    for (const name of ["openai", "gemini", "FAKE", "", "fake "])
      expect(() => portraitProvider(name), name).toThrow(/not allowed/);
  });

  it("the fake is deterministic and refuses a method that is not the product's", async () => {
    const p = portraitProvider("fake");
    const a = await p.create(input);
    const b = await p.create(input);
    expect(a).toEqual(b);
    expect(a.ok).toBe(true);
    expect(await p.create({ ...input, method: "free-text" })).toEqual({
      ok: false,
      failure: "method_not_allowed",
    });
  });
});

describe("failure words", () => {
  it("only a provider or timeout failure is worth another attempt", () => {
    const retry = PORTRAIT_FAILURE_CODES.filter(isRetryableFailure);
    expect(retry).toEqual(["provider_failed", "timeout"]);
  });
});
