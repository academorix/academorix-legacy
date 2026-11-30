import { describe, expect, it } from "vitest";

import {
  classifyProviderFailure,
  providerFailureReason,
  statusAfter,
} from "../functions/provider-status.function";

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

  it("reads a 400 that is really the account as a lasting state, by our reason code", () => {
    const at400 = (message: string) => ({ status: 400, type: "invalid_request_error", message });
    expect(classifyProviderFailure(at400("Your credit balance is too low to access"))).toBe(
      "no_credit",
    );
    expect(classifyProviderFailure(at400("You have reached your specified API usage limits"))).toBe(
      "no_credit",
    );
    expect(classifyProviderFailure(at400("The provided model identifier is invalid."))).toBe(
      "model_unavailable",
    );
    expect(classifyProviderFailure(at400("messages.0.content: field required"))).toBe("other");
    expect(providerFailureReason(at400("inference_geo: not allowed for this workspace"))).toBe(
      "inference_geo_rejected",
    );
    expect(providerFailureReason(at400("fallbacks: Extra inputs are not permitted"))).toBe(
      "fallbacks_rejected",
    );
    // A 429 / 500 with the same words stays a retryable failure.
    expect(classifyProviderFailure({ status: 429, message: "usage limit" })).toBe("other");
  });

  it("maps each lasting failure to the status Settings shows", () => {
    expect(statusAfter("key_rejected")).toBe("key_rejected");
    expect(statusAfter("no_credit")).toBe("no_credit");
    expect(statusAfter("model_unavailable")).toBe("not_callable");
    expect(statusAfter("other")).toBeNull();
  });
});
