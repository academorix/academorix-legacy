import { describe, expect, it } from "vitest";

import { providerEngine, providerFailure } from "./engine";
import { classifyProviderFailure, providerFailureReason } from "./provider-status";

/*
 * The exact request each provider receives for a one-shot `ai.generate` (the shape of
 * `family.week` and `workflow.coach-brief`: one system text, one user prompt, maxOutputTokens
 * 600, no tools). A fake fetch keeps the URL, headers and body; nothing leaves the machine and the
 * key is a sentinel. `toEqual` on the whole body: a field the SDK starts sending (temperature,
 * top_k, thinking, cache_control, an empty block) fails here before a provider answers 400.
 *
 * Checked against the providers' documented request schemas (26 Nov 2026):
 *   Claude API  POST /v1/messages: model, max_tokens, system text blocks, one user message;
 *               `inference_geo` (Claude 4.6+), `fallbacks: "default"` with the
 *               `server-side-fallback-2026-07-01` beta (the only date that accepts "default").
 *   Bedrock     POST /model/zai.glm-5/converse in eu-north-1: system, messages,
 *               inferenceConfig.maxTokens; bearer auth; no Anthropic-only field.
 */

const KEY = "sentinel-ai-request-shape-5e1f-never-printed";

interface Seen {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

function recorder(response: () => Response) {
  const seen: Seen[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    seen.push({
      url: input instanceof Request ? input.url : String(input),
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
    });
    return response();
  }) as typeof fetch;
  return { fetchImpl, seen };
}

const anthropicOk = () =>
  Response.json({
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "claude-sonnet-5-5",
    content: [{ type: "text", text: "ok" }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  });

const bedrockOk = () =>
  Response.json({
    output: { message: { role: "assistant", content: [{ text: "ok" }] } },
    stopReason: "end_turn",
    usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
    metrics: { latencyMs: 1 },
  });

const SYSTEM = "You are Academorix AI.\nWrite in English.";
const PROMPT = 'Task: Write the guardian a short weekly summary.\n\nFacts (JSON): {"children":[]}';
const req = { system: SYSTEM, prompt: PROMPT, maxOutputTokens: 600 };

describe("the request a one-shot generate sends (pinned)", () => {
  it("Claude API: exactly the documented Messages fields, the fallback beta and the US pin", async () => {
    const r = recorder(anthropicOk);
    const e = providerEngine("anthropic", KEY, "claude-sonnet-5-5", "us", r.fetchImpl);
    expect((await e.generate(req)).text).toBe("ok");
    expect(r.seen).toHaveLength(1);
    const s = r.seen[0]!;
    expect(s.url).toBe("https://api.anthropic.com/v1/messages");
    expect(s.body).toEqual({
      model: "claude-sonnet-5-5",
      max_tokens: 600,
      inference_geo: "us",
      fallbacks: "default",
      system: [{ type: "text", text: SYSTEM }],
      messages: [{ role: "user", content: [{ type: "text", text: PROMPT }] }],
    });
    expect(s.headers["anthropic-version"]).toBe("2023-06-01");
    expect(s.headers["anthropic-beta"]).toBe("server-side-fallback-2026-07-01");
    expect(s.headers["x-api-key"]).toBe(KEY);
  });

  it("Claude API: a Haiku-class model gets no fallbacks and no beta header", async () => {
    const r = recorder(anthropicOk);
    await providerEngine("anthropic", KEY, "claude-haiku-5-5", "us", r.fetchImpl).generate(req);
    const s = r.seen[0]!;
    expect(s.body).toEqual({
      model: "claude-haiku-5-5",
      max_tokens: 600,
      inference_geo: "us",
      system: [{ type: "text", text: SYSTEM }],
      messages: [{ role: "user", content: [{ type: "text", text: PROMPT }] }],
    });
    expect(s.headers["anthropic-beta"]).toBeUndefined();
  });

  it("Bedrock: exactly the Converse fields for GLM-5 in eu-north-1, bearer auth", async () => {
    const r = recorder(bedrockOk);
    const e = providerEngine("bedrock", KEY, "zai.glm-5", "us", r.fetchImpl);
    expect((await e.generate(req)).text).toBe("ok");
    expect(r.seen).toHaveLength(1);
    const s = r.seen[0]!;
    expect(s.url).toBe("https://bedrock-runtime.eu-north-1.amazonaws.com/model/zai.glm-5/converse");
    expect(s.body).toEqual({
      system: [{ text: SYSTEM }],
      messages: [{ role: "user", content: [{ text: PROMPT }] }],
      inferenceConfig: { maxTokens: 600 },
    });
    expect(s.headers.authorization).toBe(`Bearer ${KEY}`);
  });
});

describe("a provider 400 is logged with our reason code, never the provider's text", () => {
  const fail = async (
    p: "anthropic" | "bedrock",
    status: number,
    body: unknown,
    headers: Record<string, string> = {},
  ) => {
    const r = recorder(
      () =>
        new Response(JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json", ...headers },
        }),
    );
    const model = p === "anthropic" ? "claude-sonnet-5-5" : "zai.glm-5";
    const err = await providerEngine(p, KEY, model, "us", r.fetchImpl)
      .generate(req)
      .then(() => null)
      .catch((x: unknown) => x);
    return providerFailure(err);
  };

  it("Claude API: an empty credit balance is a 400 invalid_request_error, read as no credit", async () => {
    const f = await fail("anthropic", 400, {
      type: "error",
      error: {
        type: "invalid_request_error",
        message:
          "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.",
      },
    });
    expect(f).toMatchObject({ status: 400, type: "invalid_request_error" });
    expect(providerFailureReason(f)).toBe("credit_balance_low");
    expect(classifyProviderFailure(f)).toBe("no_credit");
  });

  it("Claude API: a reached spend limit is a 400 too, read as no credit", async () => {
    const f = await fail("anthropic", 400, {
      type: "error",
      error: {
        type: "invalid_request_error",
        message: "You have reached your specified API usage limits. You will regain access on …",
      },
    });
    expect(providerFailureReason(f)).toBe("spend_limit_reached");
    expect(classifyProviderFailure(f)).toBe("no_credit");
  });

  it("Bedrock: the exception name comes from x-amzn-errortype; the message maps to a code", async () => {
    const f = await fail(
      "bedrock",
      400,
      { message: "The provided model identifier is invalid." },
      {
        "x-amzn-errortype":
          "ValidationException:http://internal.amazon.com/coral/com.amazon.bedrock/",
      },
    );
    expect(f).toMatchObject({ status: 400, type: "ValidationException" });
    expect(providerFailureReason(f)).toBe("model_id_invalid");
    expect(classifyProviderFailure(f)).toBe("model_unavailable");
  });

  it("Bedrock: an account the model won't serve is model_unavailable, a malformed one stays other", async () => {
    const blocked = await fail(
      "bedrock",
      400,
      { message: "Operation not allowed" },
      { "x-amzn-errortype": "ValidationException" },
    );
    expect(providerFailureReason(blocked)).toBe("operation_not_allowed");
    expect(classifyProviderFailure(blocked)).toBe("model_unavailable");
    const malformed = await fail(
      "bedrock",
      400,
      { message: "Malformed input request: expected an array of messages" },
      { "x-amzn-errortype": "ValidationException" },
    );
    expect(providerFailureReason(malformed)).toBe("request_malformed");
    expect(classifyProviderFailure(malformed)).toBe("other");
  });

  it("an unknown message is 'unrecognised', and a header that isn't a bare name is dropped", () => {
    expect(providerFailureReason({ message: "something new" })).toBe("unrecognised");
    const e = Object.assign(new Error("x"), {
      statusCode: 400,
      responseHeaders: { "x-amzn-errortype": "not a name; drop table" },
    });
    expect(providerFailure(e).type).toBeNull();
  });
});
