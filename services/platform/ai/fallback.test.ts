import { describe, expect, it } from "vitest";

import { fallbackProvider, fallbackTrigger, modelFallbackTrigger } from "./fallback";

/** A provider HTTP error shaped like the AI SDK's AI_APICallError. */
const apiError = (status: number, type = "api_error") =>
  Object.assign(new Error(`provider ${status}`), {
    name: "AI_APICallError",
    statusCode: status,
    responseBody: JSON.stringify({ type: "error", error: { type, message: `provider ${status}` } }),
  });

/** The AI SDK's RetryError after its own retries: the last attempt's error inside. */
const retried = (last: unknown, reason = "maxRetriesExceeded") =>
  Object.assign(new Error("Failed after 3 attempts"), {
    name: "AI_RetryError",
    reason,
    lastError: last,
    errors: [last, last, last],
  });

describe("fallbackTrigger: only a timeout, an overload or a server error moves a call", () => {
  it("reads a timeout from the error name or the undici code, also behind a cause", () => {
    expect(fallbackTrigger(new DOMException("timed out", "TimeoutError"))).toBe("timeout");
    expect(
      fallbackTrigger(
        Object.assign(new Error("Cannot connect to API"), {
          name: "AI_APICallError",
          cause: Object.assign(new Error("Connect Timeout Error"), {
            code: "UND_ERR_CONNECT_TIMEOUT",
          }),
        }),
      ),
    ).toBe("timeout");
    expect(fallbackTrigger(Object.assign(new Error("socket"), { code: "ETIMEDOUT" }))).toBe(
      "timeout",
    );
  });

  it("reads an overload from 529 or the overloaded_error type", () => {
    expect(fallbackTrigger(apiError(529, "overloaded_error"))).toBe("overload");
    expect(fallbackTrigger(apiError(503, "overloaded_error"))).toBe("overload");
  });

  it("reads any other 5xx as a server error", () => {
    expect(fallbackTrigger(apiError(500))).toBe("server_error");
    expect(fallbackTrigger(apiError(503, "ServiceUnavailableException"))).toBe("server_error");
  });

  it("reads a stream's error part (no status) by its type", () => {
    expect(fallbackTrigger({ type: "overloaded_error", message: "Overloaded" })).toBe("overload");
    expect(fallbackTrigger({ type: "api_error", message: "Internal error" })).toBe("server_error");
    expect(fallbackTrigger({ type: "rate_limit_error", message: "slow down" })).toBeNull();
    expect(fallbackTrigger({ type: "invalid_request_error", message: "bad" })).toBeNull();
  });

  it("reads through the SDK's RetryError to the last attempt", () => {
    expect(fallbackTrigger(retried(apiError(529, "overloaded_error")))).toBe("overload");
    expect(fallbackTrigger(retried(apiError(502)))).toBe("server_error");
  });

  it("never moves a refusal, a rate limit, an account problem or a bad request", () => {
    const refused = Object.assign(new Error("the model declined this request"), {
      name: "ModelRefusedError",
    });
    expect(fallbackTrigger(refused)).toBeNull();
    for (const [status, type] of [
      [429, "rate_limit_error"],
      [401, "authentication_error"],
      [402, "billing_error"],
      [403, "permission_error"],
      [404, "not_found_error"],
      [400, "invalid_request_error"],
    ] as const) {
      expect(fallbackTrigger(apiError(status, type))).toBeNull();
      expect(fallbackTrigger(retried(apiError(status, type)))).toBeNull();
    }
  });

  it("never moves a call the caller stopped, or a network error that is not a timeout", () => {
    expect(fallbackTrigger(new DOMException("aborted", "AbortError"))).toBeNull();
    expect(fallbackTrigger(retried(apiError(500), "abort"))).toBeNull();
    expect(
      fallbackTrigger(
        Object.assign(new Error("Cannot connect to API"), {
          name: "AI_APICallError",
          cause: Object.assign(new TypeError("fetch failed"), { code: "ECONNREFUSED" }),
        }),
      ),
    ).toBeNull();
    expect(fallbackTrigger(new Error("something else"))).toBeNull();
    expect(fallbackTrigger(null)).toBeNull();
    expect(fallbackTrigger("a string")).toBeNull();
  });
});

describe("fallbackProvider: the other provider, never one the academy turned down", () => {
  it("has nothing to fall back to while Bedrock is not allowed", () => {
    for (const primary of ["anthropic", "bedrock"] as const)
      expect(fallbackProvider({ primary, stored: "default", bedrockAllowed: false })).toBeNull();
  });

  it("moves a call that follows the platform default to the other provider", () => {
    expect(
      fallbackProvider({ primary: "anthropic", stored: "default", bedrockAllowed: true }),
    ).toBe("bedrock");
    expect(fallbackProvider({ primary: "bedrock", stored: "default", bedrockAllowed: true })).toBe(
      "anthropic",
    );
    expect(fallbackProvider({ primary: "anthropic", stored: null, bedrockAllowed: true })).toBe(
      "bedrock",
    );
    // A missing or unknown stored value follows the platform (provider-policy.ts choiceOf).
    expect(fallbackProvider({ primary: "bedrock", stored: "garbled", bedrockAllowed: true })).toBe(
      "anthropic",
    );
  });

  it("never moves an academy's call off the provider it chose", () => {
    expect(
      fallbackProvider({ primary: "anthropic", stored: "anthropic", bedrockAllowed: true }),
    ).toBeNull();
    expect(
      fallbackProvider({ primary: "bedrock", stored: "bedrock", bedrockAllowed: true }),
    ).toBeNull();
  });

  it("may move a call an operator override ran elsewhere back to the academy's own choice", () => {
    expect(
      fallbackProvider({ primary: "anthropic", stored: "bedrock", bedrockAllowed: true }),
    ).toBe("bedrock");
  });
});

describe("modelFallbackTrigger: a Bedrock model moves on a throttle too (ACA-2616)", () => {
  it("a 429 moves the model (Bedrock's per-model quota), never the provider", () => {
    expect(modelFallbackTrigger(apiError(429, "ThrottlingException"))).toBe("throttle");
    expect(modelFallbackTrigger(retried(apiError(429)))).toBe("throttle");
    expect(modelFallbackTrigger({ type: "ThrottlingException", message: "slow down" })).toBe(
      "throttle",
    );
    expect(fallbackTrigger(apiError(429, "ThrottlingException"))).toBeNull();
    expect(fallbackTrigger({ type: "ThrottlingException", message: "slow down" })).toBeNull();
  });

  it("the provider fallback's triggers move it too", () => {
    expect(modelFallbackTrigger(apiError(500))).toBe("server_error");
    expect(modelFallbackTrigger(apiError(503, "ServiceUnavailableException"))).toBe("server_error");
    expect(modelFallbackTrigger(apiError(529, "overloaded_error"))).toBe("overload");
    expect(modelFallbackTrigger(new DOMException("timed out", "TimeoutError"))).toBe("timeout");
  });

  it("never a refusal, a request or account error, or a call the caller stopped", () => {
    for (const status of [400, 401, 403, 404, 422])
      expect(modelFallbackTrigger(apiError(status)), String(status)).toBeNull();
    expect(
      modelFallbackTrigger(Object.assign(new Error("no"), { name: "ModelRefusedError" })),
    ).toBeNull();
    expect(modelFallbackTrigger(new DOMException("stopped", "AbortError"))).toBeNull();
    expect(modelFallbackTrigger(retried(apiError(429), "abort"))).toBeNull();
  });
});
