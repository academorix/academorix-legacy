import { describe, expect, it } from "vitest";

import { classifyProviderFailure } from "./provider-status";

describe("provider failures the account can't fix by retrying", () => {
  it("treats 403 / 404 and access-denied or unknown-model messages as model_unavailable", () => {
    expect(classifyProviderFailure({ status: 403, message: "Forbidden" })).toBe(
      "model_unavailable",
    );
    expect(classifyProviderFailure({ status: 404, message: "Not Found" })).toBe(
      "model_unavailable",
    );
    expect(
      classifyProviderFailure({
        status: 400,
        message:
          "AI_APICallError: AccessDeniedException: anthropic.claude-sonnet-5-5 is not available for this account",
      }),
    ).toBe("model_unavailable");
    expect(classifyProviderFailure({ status: 0, message: "Error: model does not exist" })).toBe(
      "model_unavailable",
    );
  });

  it("leaves rate limits, server errors and network failures as other", () => {
    expect(classifyProviderFailure({ status: 429, message: "Too many requests" })).toBe("other");
    expect(classifyProviderFailure({ status: 500, message: "Internal error" })).toBe("other");
    expect(classifyProviderFailure({ status: 0, message: "TypeError: fetch failed" })).toBe(
      "other",
    );
  });
});
