import { describe, expect, it } from "vitest";

import { BEDROCK_MODEL, BEDROCK_REGION } from "../functions/bedrock-policy.function";
import { MODEL_ID } from "../services/config.service";
import { bedrockExceptionName, providerFailure } from "../functions/engine.function";

/*
 * The owner's provider set (2026-11-12): the Claude API through `@ai-sdk/anthropic`, and Z.ai
 * GLM-5 on Amazon Bedrock through the Converse API in eu-north-1 (`@ai-sdk/amazon-bedrock`).
 * Claude on Bedrock (the Messages API on bedrock-runtime, the EU geo profile) is gone. Provider
 * failures are logged with status + message.
 */

describe("provider config", () => {
  it("runs GLM-5 in Stockholm on Bedrock and Sonnet on the Claude API", () => {
    expect(BEDROCK_REGION).toBe("eu-north-1");
    expect(MODEL_ID.bedrock).toBe(BEDROCK_MODEL);
    expect(MODEL_ID.bedrock).toBe("zai.glm-5");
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

describe("bedrockExceptionName", () => {
  // Bedrock Mantle answers in OpenAI's body shape; the AWS exception is in the header.
  const denied = () =>
    Object.assign(new Error("fake AccessDeniedException"), {
      name: "AI_APICallError",
      statusCode: 403,
      responseBody: JSON.stringify({ error: { type: "permission_error", message: "x" } }),
      responseHeaders: {
        "x-amzn-errortype":
          "AccessDeniedException:http://internal.amazon.com/coral/com.amazon.bedrock/",
      },
    });

  it("reads the x-amzn-errortype name, cut at the first ':', while providerFailure keeps the body type", () => {
    expect(bedrockExceptionName(denied())).toBe("AccessDeniedException");
    expect(providerFailure(denied()).type).toBe("permission_error");
  });

  it("finds it on a retry error's last error or on a cause", () => {
    expect(bedrockExceptionName({ name: "AI_RetryError", lastError: denied() })).toBe(
      "AccessDeniedException",
    );
    expect(bedrockExceptionName(new Error("wrapped", { cause: denied() }))).toBe(
      "AccessDeniedException",
    );
  });

  it("is null without the header, for a header that isn't a plain name, or for a non-object", () => {
    expect(bedrockExceptionName(new Error("fetch failed"))).toBeNull();
    expect(bedrockExceptionName("boom")).toBeNull();
    expect(bedrockExceptionName(null)).toBeNull();
    expect(
      bedrockExceptionName({ responseHeaders: { "x-amzn-errortype": "not a name; x=1" } }),
    ).toBeNull();
    expect(bedrockExceptionName({ responseHeaders: { "x-amzn-errortype": 7 } })).toBeNull();
  });
});
