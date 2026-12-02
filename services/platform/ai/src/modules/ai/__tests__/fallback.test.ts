/*
 * The engine's provider fallback, the pure rules (fallback.ts): which failures move a call, which
 * provider it may move to, and that a call with athlete data never moves to the Claude API the
 * academy did not choose (ACA-2892), and never while the ACA-2554 gate is off, whatever the academy
 * chose (CTO 2 Dec 2026). The real endpoint's flow is in fallback-flow.test.ts. Every case sets the
 * gate (`anthropicAthleteData`) explicitly, and the athlete-data cases the gate must not change
 * run in both states (CTO 2 Dec 2026, g2); none relies on a default.
 */
import { describe, expect, it } from "vitest";

import {
  fallbackProvider,
  fallbackTrigger,
  modelFallbackTrigger,
} from "../functions/fallback.function";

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

/**
 * Everything else a provider fallback needs, all open: the cross-provider switch on (its default),
 * the academy's AI consent, legal v1.0 with Bedrock in eu-north-1 (the default Region) and the
 * Claude API in the United States, for a call without athlete data (the athlete-data rule,
 * ACA-2892, has its own block below), with the ACA-2554 gate set explicitly off.
 */
const OPEN = {
  crossProvider: true,
  academyConsent: true,
  legalVersion: "1.0",
  bedrockRegion: "",
  inferenceGeo: "us",
  dataClass: "none",
  anthropicAthleteData: false,
} as const;
/** Both gate states, for the cases the gate must not change. */
const GATE_STATES = [false, true] as const;

describe("a call with athlete data never falls back to the Claude API (ACA-2892)", () => {
  it("Bedrock failed, athlete data, the academy on the platform default: no move, gate on or off", () => {
    for (const stored of ["default", null, undefined, "garbled"])
      for (const anthropicAthleteData of GATE_STATES)
        expect(
          fallbackProvider({
            ...OPEN,
            primary: "bedrock",
            stored,
            bedrockAllowed: true,
            dataClass: "athlete",
            anthropicAthleteData,
          }),
          `${String(stored)} / ${String(anthropicAthleteData)}`,
        ).toBeNull();
  });

  it("an unknown data class is athlete data (fails closed), gate on or off", () => {
    for (const dataClass of [null, undefined])
      for (const anthropicAthleteData of GATE_STATES)
        expect(
          fallbackProvider({
            ...OPEN,
            primary: "bedrock",
            stored: "default",
            bedrockAllowed: true,
            dataClass,
            anthropicAthleteData,
          }),
        ).toBeNull();
  });

  it("a call without athlete data keeps its fallback to the Claude API, gate on or off", () => {
    for (const anthropicAthleteData of GATE_STATES)
      expect(
        fallbackProvider({
          ...OPEN,
          primary: "bedrock",
          stored: "default",
          bedrockAllowed: true,
          anthropicAthleteData,
        }),
      ).toBe("anthropic");
  });

  it("the academy's own Claude API choice lets athlete data move there only while the gate is on", () => {
    expect(
      fallbackProvider({
        ...OPEN,
        primary: "bedrock",
        stored: "anthropic",
        bedrockAllowed: true,
        dataClass: "athlete",
        anthropicAthleteData: true,
      }),
    ).toBe("anthropic");
    for (const anthropicAthleteData of [false, undefined])
      expect(
        fallbackProvider({
          ...OPEN,
          primary: "bedrock",
          stored: "anthropic",
          bedrockAllowed: true,
          dataClass: "athlete",
          anthropicAthleteData,
        }),
        String(anthropicAthleteData),
      ).toBeNull();
  });

  it("athlete data still moves the other way, to Bedrock (the provider that keeps it from the model maker)", () => {
    for (const anthropicAthleteData of GATE_STATES)
      expect(
        fallbackProvider({
          ...OPEN,
          primary: "anthropic",
          stored: "default",
          bedrockAllowed: true,
          dataClass: "athlete",
          anthropicAthleteData,
        }),
      ).toBe("bedrock");
  });
});

describe("fallbackProvider: the other provider, never one the academy turned down", () => {
  it("has nothing to fall back to while Bedrock is not allowed", () => {
    for (const primary of ["anthropic", "bedrock"] as const)
      expect(
        fallbackProvider({ ...OPEN, primary, stored: "default", bedrockAllowed: false }),
      ).toBeNull();
  });

  it("moves a call that follows the platform default to the other provider", () => {
    expect(
      fallbackProvider({ ...OPEN, primary: "anthropic", stored: "default", bedrockAllowed: true }),
    ).toBe("bedrock");
    expect(
      fallbackProvider({ ...OPEN, primary: "bedrock", stored: "default", bedrockAllowed: true }),
    ).toBe("anthropic");
    expect(
      fallbackProvider({ ...OPEN, primary: "anthropic", stored: null, bedrockAllowed: true }),
    ).toBe("bedrock");
    // A missing or unknown stored value follows the platform (provider-policy.ts choiceOf).
    expect(
      fallbackProvider({ ...OPEN, primary: "bedrock", stored: "garbled", bedrockAllowed: true }),
    ).toBe("anthropic");
  });

  it("never moves an academy's call off the provider it chose", () => {
    expect(
      fallbackProvider({
        ...OPEN,
        primary: "anthropic",
        stored: "anthropic",
        bedrockAllowed: true,
      }),
    ).toBeNull();
    expect(
      fallbackProvider({ ...OPEN, primary: "bedrock", stored: "bedrock", bedrockAllowed: true }),
    ).toBeNull();
  });

  it("may move a call an operator override ran elsewhere back to the academy's own choice", () => {
    expect(
      fallbackProvider({ ...OPEN, primary: "anthropic", stored: "bedrock", bedrockAllowed: true }),
    ).toBe("bedrock");
  });
});

describe("the cross-provider switch (ai.fallback.crossProvider, ACA-2616 r3)", () => {
  it("on (the default): a call that follows the platform default moves to the other provider", () => {
    expect(
      fallbackProvider({ ...OPEN, primary: "anthropic", stored: "default", bedrockAllowed: true }),
    ).toBe("bedrock");
    expect(
      fallbackProvider({ ...OPEN, primary: "bedrock", stored: "default", bedrockAllowed: true }),
    ).toBe("anthropic");
  });

  it("off: a call never moves between Amazon Bedrock and the Claude API, either way", () => {
    for (const primary of ["anthropic", "bedrock"] as const)
      for (const stored of ["default", null, "anthropic", "bedrock"])
        expect(
          fallbackProvider({
            ...OPEN,
            crossProvider: false,
            primary,
            stored,
            bedrockAllowed: true,
          }),
          `${primary} ${String(stored)}`,
        ).toBeNull();
  });
});

describe("a provider fallback passes the route gate and the academy's consent like a first call", () => {
  it("is refused to a Bedrock Region the legal version in force does not name", () => {
    for (const bedrockRegion of ["us-east-1", "us-west-2", "eu-west-1", "me-central-1"])
      expect(
        fallbackProvider({
          ...OPEN,
          bedrockRegion,
          primary: "anthropic",
          stored: "default",
          bedrockAllowed: true,
        }),
        bedrockRegion,
      ).toBeNull();
    // eu-north-1, named by legal v1.0, by value or as the empty default.
    for (const bedrockRegion of ["eu-north-1", "", null])
      expect(
        fallbackProvider({
          ...OPEN,
          bedrockRegion,
          primary: "anthropic",
          stored: "default",
          bedrockAllowed: true,
        }),
      ).toBe("bedrock");
  });

  it("is refused to the Claude API on an inference location the legal text does not name", () => {
    expect(
      fallbackProvider({
        ...OPEN,
        inferenceGeo: "global",
        primary: "bedrock",
        stored: "default",
        bedrockAllowed: true,
      }),
    ).toBeNull();
  });

  it("is refused under a legal version with no approved list (unknown, future, malformed)", () => {
    for (const legalVersion of ["1.0.3", "2.2", "9.0.0", "", null, "garbled"])
      for (const primary of ["anthropic", "bedrock"] as const)
        expect(
          fallbackProvider({
            ...OPEN,
            legalVersion,
            primary,
            stored: "default",
            bedrockAllowed: true,
          }),
          `${String(legalVersion)} ${primary}`,
        ).toBeNull();
    // v1.0.1, v1.0.2 and v1.0.3 name the same as v1.0.
    for (const legalVersion of ["1.0.1", "1.0.2", "1.0.3"])
      expect(
        fallbackProvider({
          ...OPEN,
          legalVersion,
          primary: "anthropic",
          stored: "default",
          bedrockAllowed: true,
        }),
        legalVersion,
      ).toBe("bedrock");
  });

  it("is refused without the academy's AI consent", () => {
    for (const primary of ["anthropic", "bedrock"] as const)
      expect(
        fallbackProvider({
          ...OPEN,
          academyConsent: false,
          primary,
          stored: "default",
          bedrockAllowed: true,
        }),
        primary,
      ).toBeNull();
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

describe("Bedrock is the Claude API's mapped fallback; the athlete-data gate is the master (ACA-2554, CTO 2 Dec 2026)", () => {
  it("a Claude API call on the platform default falls back to Bedrock, athlete data or not", () => {
    for (const dataClass of ["athlete", "none", null, undefined] as const)
      for (const anthropicAthleteData of GATE_STATES)
        expect(
          fallbackProvider({
            ...OPEN,
            primary: "anthropic",
            stored: "default",
            bedrockAllowed: true,
            dataClass,
            anthropicAthleteData,
          }),
          `${String(dataClass)} / ${String(anthropicAthleteData)}`,
        ).toBe("bedrock");
  });

  it("gate on: a platform-default academy's athlete-data call still never falls back to the Claude API", () => {
    for (const stored of ["default", null, undefined, "garbled"])
      expect(
        fallbackProvider({
          ...OPEN,
          primary: "bedrock",
          stored,
          bedrockAllowed: true,
          dataClass: "athlete",
          anthropicAthleteData: true,
        }),
        String(stored),
      ).toBeNull();
  });

  it("gate off: no athlete-data move to the Claude API, the academy's Claude API choice included", () => {
    for (const stored of ["default", "anthropic", null])
      expect(
        fallbackProvider({
          ...OPEN,
          primary: "bedrock",
          stored,
          bedrockAllowed: true,
          dataClass: "athlete",
          anthropicAthleteData: false,
        }),
        String(stored),
      ).toBeNull();
    // A call without athlete data keeps its fallback to the Claude API.
    expect(
      fallbackProvider({
        ...OPEN,
        primary: "bedrock",
        stored: "default",
        bedrockAllowed: true,
        dataClass: "none",
        anthropicAthleteData: false,
      }),
    ).toBe("anthropic");
  });

  it("gate on: an academy that chose Bedrock never moves to the Claude API", () => {
    expect(
      fallbackProvider({
        ...OPEN,
        primary: "bedrock",
        stored: "bedrock",
        bedrockAllowed: true,
        dataClass: "athlete",
        anthropicAthleteData: true,
      }),
    ).toBeNull();
  });

  it("gate off: no input moves an athlete-data call to the Claude API (exhaustive)", () => {
    const leaks: string[] = [];
    let decisions = 0;
    for (const primary of ["anthropic", "bedrock"] as const)
      for (const stored of ["default", "anthropic", "bedrock", null, undefined, "garbled"])
        for (const dataClass of ["athlete", null, undefined] as const)
          for (const anthropicAthleteData of [false, undefined])
            for (const crossProvider of [true, false])
              for (const academyConsent of [true, false])
                for (const bedrockAllowed of [true, false])
                  for (const legalVersion of ["1.0", "1.0.2", null])
                    for (const inferenceGeo of ["us", "global"] as const) {
                      decisions++;
                      const to = fallbackProvider({
                        primary,
                        stored,
                        bedrockAllowed,
                        crossProvider,
                        academyConsent,
                        legalVersion,
                        bedrockRegion: "",
                        inferenceGeo,
                        dataClass,
                        anthropicAthleteData,
                      });
                      if (to === "anthropic")
                        leaks.push(JSON.stringify({ primary, stored, dataClass, bedrockAllowed }));
                    }
    expect(decisions).toBe(2 * 6 * 3 * 2 * 2 * 2 * 2 * 3 * 2);
    expect(leaks).toEqual([]);
  });
});
