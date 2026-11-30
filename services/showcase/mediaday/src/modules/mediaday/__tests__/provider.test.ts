import {
  FAKE_PORTRAIT_COST_MICROS,
  PORTRAIT_METHOD,
  PORTRAIT_PROVIDER_ALLOW,
} from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { afterEach, describe, expect, it } from "vitest";

import { refusalCode } from "../services/credits.service";
import { PORTRAIT_FAILURE_CODES, isRetryableFailure } from "../functions/failure.function";
import { _setPortraitProvider, portraitProvider } from "../functions/provider.function";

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
    // It reports a cost like a real provider, so the AI ledger's metering runs end to end.
    expect(a.ok && a.costMicros).toBe(FAKE_PORTRAIT_COST_MICROS);
    expect(await p.create({ ...input, method: "free-text" })).toEqual({
      ok: false,
      failure: "method_not_allowed",
    });
  });
});

describe("failure words", () => {
  it("only a provider or timeout failure is worth another attempt", () => {
    const retry = PORTRAIT_FAILURE_CODES.filter(isRetryableFailure);
    expect(retry).toEqual(["provider_failed", "timeout", "credits_unavailable"]);
  });

  it("the ledger's answer becomes a closed word: paused, AI off, or away", () => {
    expect(refusalCode(APIError.resourceExhausted("paused"))).toBe("credits_paused");
    expect(refusalCode(APIError.failedPrecondition("off"))).toBe("ai_off");
    for (const other of [APIError.unavailable("down"), new Error("boom"), null])
      expect(refusalCode(other)).toBe("credits_unavailable");
    // A pause or a switch that is off waits for a person: no automatic retry.
    expect(isRetryableFailure("credits_paused")).toBe(false);
    expect(isRetryableFailure("ai_off")).toBe(false);
  });
});
