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
 *   Bedrock     POST https://bedrock-mantle.eu-north-1.api.aws/v1/chat/completions (the Mantle
 *               endpoint's OpenAI-compatible Chat Completions API): model zai.glm-5, max_tokens,
 *               a system and a user message; `Authorization: Bearer <Bedrock API key>`; no
 *               Anthropic-only field. The same body the operator's hand check answered "OK" to
 *               from our AWS account, where Converse answers "Operation not allowed".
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
    id: "chatcmpl-test",
    object: "chat.completion",
    created: 0,
    model: "zai.glm-5",
    choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
    usage: { prompt_tokens: 7, completion_tokens: 1, total_tokens: 8 },
  });

const chunk = (choices: unknown[], usage?: unknown) =>
  JSON.stringify({
    id: "c",
    object: "chat.completion.chunk",
    created: 0,
    model: "zai.glm-5",
    choices,
    ...(usage ? { usage } : {}),
  });

const MANTLE_URL = "https://bedrock-mantle.eu-north-1.api.aws/v1/chat/completions";
const MANTLE_MESSAGES = (system: string, prompt: string) => [
  { role: "system", content: system },
  { role: "user", content: prompt },
];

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

  it("Claude API: a picture goes as one base64 image block ahead of the prompt (ACA-1275)", async () => {
    const r = recorder(anthropicOk);
    const png =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    await providerEngine("anthropic", KEY, "claude-sonnet-5-5", "us", r.fetchImpl).generate({
      ...req,
      images: [{ mediaType: "image/png", data: png }],
    });
    expect(r.seen).toHaveLength(1);
    expect(r.seen[0]?.body).toEqual({
      model: "claude-sonnet-5-5",
      max_tokens: 600,
      inference_geo: "us",
      fallbacks: "default",
      system: [{ type: "text", text: SYSTEM }],
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: "image/png", data: png } },
            { type: "text", text: PROMPT },
          ],
        },
      ],
    });
  });

  it("Bedrock: exactly the Mantle Chat Completions fields for GLM-5 in eu-north-1, bearer auth", async () => {
    const r = recorder(bedrockOk);
    const e = providerEngine("bedrock", KEY, "zai.glm-5", "us", r.fetchImpl);
    const out = await e.generate(req);
    expect(out.text).toBe("ok");
    expect(out.usage).toEqual({ inputTokens: 7, outputTokens: 1 });
    expect(r.seen).toHaveLength(1);
    const s = r.seen[0]!;
    expect(s.url).toBe(MANTLE_URL);
    expect(s.body).toEqual({
      model: "zai.glm-5",
      max_tokens: 600,
      messages: MANTLE_MESSAGES(SYSTEM, PROMPT),
    });
    expect(s.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(s.headers["content-type"]).toBe("application/json");
    // Bearer only: no SigV4 headers, no Anthropic header.
    expect(Object.keys(s.headers).filter((h) => /^x-amz-|^anthropic-|^x-api-key$/.test(h))).toEqual(
      [],
    );
  });

  it("Bedrock streaming: the same body with stream on and usage asked for", async () => {
    const r = recorder(
      () =>
        new Response(
          [
            chunk([{ index: 0, delta: { role: "assistant", content: "o" }, finish_reason: null }]),
            chunk([{ index: 0, delta: { content: "k" }, finish_reason: "stop" }]),
            chunk([], { prompt_tokens: 7, completion_tokens: 1, total_tokens: 8 }),
            "[DONE]",
          ]
            .map((d) => `data: ${d}\n\n`)
            .join(""),
          { status: 200, headers: { "content-type": "text/event-stream" } },
        ),
    );
    const out = providerEngine("bedrock", KEY, "zai.glm-5", "us", r.fetchImpl).stream(req);
    let text = "";
    for await (const d of out.deltas) text += d;
    await out.done;
    expect(text).toBe("ok");
    expect(await out.usage).toEqual({ inputTokens: 7, outputTokens: 1 });
    const s = r.seen[0]!;
    expect(s.url).toBe(MANTLE_URL);
    expect(s.body).toEqual({
      model: "zai.glm-5",
      max_tokens: 600,
      messages: MANTLE_MESSAGES(SYSTEM, PROMPT),
      stream: true,
      stream_options: { include_usage: true },
    });
  });

  it("Bedrock: a content_filter finish is the model declining, never an empty answer", async () => {
    const r = recorder(() =>
      Response.json({
        id: "c",
        object: "chat.completion",
        created: 0,
        model: "zai.glm-5",
        choices: [
          {
            index: 0,
            message: { role: "assistant", content: "" },
            finish_reason: "content_filter",
          },
        ],
        usage: { prompt_tokens: 7, completion_tokens: 0, total_tokens: 7 },
      }),
    );
    await expect(
      providerEngine("bedrock", KEY, "zai.glm-5", "us", r.fetchImpl).generate(req),
    ).rejects.toThrow("the model declined this request");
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

  it("Bedrock Mantle: an OpenAI-style error body is read the same way", async () => {
    const f = await fail(
      "bedrock",
      400,
      { error: { message: "Operation not allowed", type: "invalid_request_error", code: null } },
      { "x-amzn-errortype": "ValidationException" },
    );
    expect(f).toMatchObject({ status: 400, type: "invalid_request_error" });
    expect(providerFailureReason(f)).toBe("operation_not_allowed");
    expect(classifyProviderFailure(f)).toBe("model_unavailable");
  });

  it("Bedrock: a Bedrock-style body; the exception name comes from x-amzn-errortype", async () => {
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
