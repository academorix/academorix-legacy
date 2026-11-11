import { describe, expect, it } from "vitest";

import { classifyProviderFailure, statusAfter } from "./provider-status";

describe("provider failures that retrying won't fix (status and error type only)", () => {
  it("tells a rejected key, no credit and an unavailable model apart", () => {
    expect(classifyProviderFailure({ status: 401, type: "authentication_error" })).toBe(
      "key_rejected",
    );
    expect(classifyProviderFailure({ status: 402, type: "billing_error" })).toBe("no_credit");
    expect(classifyProviderFailure({ status: 404, type: "not_found_error" })).toBe(
      "model_unavailable",
    );
    expect(classifyProviderFailure({ status: 403, type: "permission_error" })).toBe(
      "model_unavailable",
    );
    expect(classifyProviderFailure({ status: 0, type: "billing_error" })).toBe("no_credit");
  });

  it("keeps the Bedrock AccessDenied body as model_unavailable", () => {
    expect(
      classifyProviderFailure({
        status: 400,
        message: "AccessDeniedException: model not available",
      }),
    ).toBe("model_unavailable");
  });

  it("leaves rate limits, overload, server errors and network failures as other", () => {
    for (const f of [
      { status: 429, type: "rate_limit_error" },
      { status: 529, type: "overloaded_error" },
      { status: 500, type: "api_error" },
      { status: 0, message: "TypeError: fetch failed" },
    ])
      expect(classifyProviderFailure(f)).toBe("other");
  });

  it("maps each lasting failure to the status Settings shows", () => {
    expect(statusAfter("key_rejected")).toBe("key_rejected");
    expect(statusAfter("no_credit")).toBe("no_credit");
    expect(statusAfter("model_unavailable")).toBe("not_callable");
    expect(statusAfter("other")).toBeNull();
  });
});
