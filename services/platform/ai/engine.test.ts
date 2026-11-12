import { describe, expect, it } from "vitest";

import { BEDROCK_BASE_URL, BEDROCK_REGION, MODEL_ID } from "./config";
import { providerFailure } from "./engine";

/*
 * Row 20.23: every Bedrock call failed — the Converse API with an `eu.` inference-profile id
 * doesn't serve current Claude models, and Sonnet 5.5 isn't on the Mantle endpoint in the EU (404).
 * Bedrock is the Messages API on bedrock-runtime with the EU geo profile id; provider failures are
 * logged with status + message.
 */

describe("provider config", () => {
  it("calls Claude in Amazon Bedrock via the EU geo profile, so data stays in EU Regions", () => {
    expect(BEDROCK_REGION).toMatch(/^eu-/);
    expect(BEDROCK_BASE_URL).toBe(
      `https://bedrock-runtime.${BEDROCK_REGION}.amazonaws.com/anthropic/v1`,
    );
    expect(MODEL_ID.bedrock).toBe("eu.anthropic.claude-sonnet-5-5");
    expect(MODEL_ID.anthropic).toBe("claude-sonnet-5-5");
  });
});

describe("providerFailure", () => {
  it("keeps the HTTP status and the provider's message", () => {
    const e = Object.assign(new Error("The provided model identifier is invalid."), {
      name: "AI_APICallError",
      statusCode: 400,
    });
    expect(providerFailure(e)).toEqual({
      status: 400,
      type: null,
      message: "AI_APICallError: The provided model identifier is invalid.",
    });
  });

  it("reads the provider's error type from its JSON body; a body that isn't JSON gives none", () => {
    const e = (responseBody: string) =>
      Object.assign(new Error("Your credit balance is too low."), {
        name: "AI_APICallError",
        statusCode: 400,
        responseBody,
      });
    expect(
      providerFailure(e(JSON.stringify({ error: { type: "billing_error", message: "x" } }))).type,
    ).toBe("billing_error");
    expect(providerFailure(e("<html>bad gateway</html>")).type).toBeNull();
  });

  it("reports 0 without a status, redacts and caps the message", () => {
    const f = providerFailure(new Error(`fetch failed for sara.h@example.ae ${"x".repeat(400)}`));
    expect(f.status).toBe(0);
    expect(f.message).toContain("[email]");
    expect(f.message).not.toContain("sara.h@example.ae");
    expect(f.message.length).toBeLessThanOrEqual(300);
  });

  it("handles a non-Error throw", () => {
    expect(providerFailure("boom")).toEqual({ status: 0, type: null, message: "boom" });
  });
});
