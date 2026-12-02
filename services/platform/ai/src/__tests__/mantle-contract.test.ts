import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { createBedrockMantle } from "@ai-sdk/amazon-bedrock/mantle";
import { describe, expect, it } from "vitest";

import { BEDROCK_MODEL, BEDROCK_REGION } from "../modules/ai/functions/bedrock-policy.function";
import {
  ModelRefusedError,
  bedrockExceptionName,
  providerEngine,
  providerFailure,
  type TextEngine,
} from "../modules/ai/functions/engine.function";
import { costMicros, meteredTokens, priceOf } from "../modules/ai/functions/prices.function";
import {
  classifyProviderFailure,
  type ProviderFailureKind,
} from "../modules/provider/functions/provider-status.function";
import {
  stepUsage,
  type StepCallOptions,
  type StepModel,
  type StepStreamPart,
} from "../modules/ai/functions/step-call.function";

/*
 * ADAPTER CONTRACT TEST FOR AMAZON BEDROCK ON MANTLE (AI-D12, ACA-1395). Since 26 Nov 2026 the
 * engine runs Z.ai GLM-5 through `@ai-sdk/amazon-bedrock/mantle` (the OpenAI-compatible Chat
 * Completions API on `bedrock-mantle.<region>.api.aws`), not Converse. This file feeds that REAL
 * adapter, through the engine's own `providerEngine` and, for the assistant's step path, straight
 * `doStream`, provider-shaped answers over a `fetch` that replays one fixture per case, and asserts
 * what comes out: text, tool calls with JSON arguments, usage (and how it is priced), a refusal as
 * `ModelRefusedError`, and the raw error shapes the engine hands to its callers (status, retry,
 * `providerFailure` and `classifyProviderFailure`). No network, no key, no provider.
 *
 * THE FIXTURES ARE HAND-WRITTEN, NOT RECORDED (contract-fixtures/bedrock-mantle/README.md): each
 * names its source and the guesses to confirm at the first live run. When a real recording
 * replaces one and the adapter reads it differently, this file goes red, which is the point.
 * The Claude API's twin (and the Converse fixtures it was written beside) is on the ai-day1 branch
 * (`adapter-contract.test.ts`); this file adds only the Mantle path the engine now runs.
 */

const root = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../modules/ai/contract-fixtures",
  "bedrock-mantle",
);

interface Fixture {
  description: string;
  source: string;
  status?: number;
  headers?: Record<string, string>;
  /** The body of a non-200 answer. */
  error?: unknown;
  fault?: "timeout" | "network";
  /** The non-streaming 200 body (`chat.completion`). */
  completion?: unknown;
  /** The `data:` events of the streaming 200 body (`chat.completion.chunk`, or an error object). */
  events?: unknown[];
}

const load = (name: string): Fixture =>
  JSON.parse(readFileSync(resolve(root, `${name}.json`), "utf8")) as Fixture;

const MANTLE_URL = /^https:\/\/bedrock-mantle\.([a-z0-9-]+)\.api\.aws\/v1\/chat\/completions$/;

interface Seen {
  region: string;
  stream: boolean;
  bearer: boolean;
  body: Record<string, unknown>;
}

/** A `fetch` for `createBedrockMantle({ fetch })` that answers every call with one fixture. */
function replayMantle(fx: Fixture, seen: (s: Seen) => void): typeof fetch {
  const f = async (input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : (input as Request).url;
    const m = MANTLE_URL.exec(url);
    if (!m)
      return new Response(JSON.stringify({ error: { message: "not a Mantle chat call" } }), {
        status: 404,
      });
    const body = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as Record<
      string,
      unknown
    >;
    seen({
      region: m[1]!,
      stream: body.stream === true,
      bearer: /^Bearer \S+$/.test(new Headers(init?.headers).get("authorization") ?? ""),
      body,
    });
    if (fx.fault === "timeout")
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    if (fx.fault === "network")
      throw new TypeError("fetch failed", { cause: new Error("connect ECONNRESET") });
    const status = fx.status ?? 200;
    if (status !== 200)
      return new Response(JSON.stringify(fx.error ?? {}), {
        status,
        headers: { "content-type": "application/json", ...fx.headers },
      });
    if (body.stream !== true)
      return new Response(JSON.stringify(fx.completion ?? {}), {
        status,
        headers: { "content-type": "application/json", ...fx.headers },
      });
    const enc = new TextEncoder();
    return new Response(
      new ReadableStream<Uint8Array>({
        start(c) {
          for (const e of fx.events ?? []) c.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`));
          c.enqueue(enc.encode("data: [DONE]\n\n"));
          c.close();
        },
      }),
      { status, headers: { "content-type": "text/event-stream", ...fx.headers } },
    );
  };
  return f as typeof fetch;
}

const KEY = "test-key-not-a-real-secret-mantle";

/** A retry-after the SDK obeys, so a retryable fixture does not wait 2 s + 4 s. */
const fast = (fx: Fixture): Fixture => ({
  ...fx,
  headers: { ...fx.headers, "retry-after-ms": "1" },
});

function exchange(name: string, tweak: (fx: Fixture) => Fixture = (fx) => fx) {
  const seen: Seen[] = [];
  const base = replayMantle(tweak(load(name)), (s) => seen.push(s));
  let n = 0;
  const fetchImpl = (async (...a: Parameters<typeof fetch>) => {
    n++;
    return base(...a);
  }) as typeof fetch;
  return {
    /** How many requests reached the (fake) provider. */
    calls: () => n,
    seen,
    /** The engine's own provider engine (generate and stream), as api.ts builds it. */
    engine: (): TextEngine =>
      providerEngine("bedrock", KEY, BEDROCK_MODEL, "us", fetchImpl, BEDROCK_REGION),
    /** The raw SDK model, as `ai.step` calls it (`doStream`), built the way engine.ts builds it. */
    model: (): StepModel =>
      createBedrockMantle({ region: BEDROCK_REGION, apiKey: KEY, fetch: fetchImpl }).chat(
        BEDROCK_MODEL,
      ) as StepModel,
  };
}

const REQ = {
  system: "You help coaches.",
  prompt: "Plan Tuesday's warm-up for Maya Haddad",
  maxOutputTokens: 300,
};

const PLAN_SCHEMA = {
  type: "object" as const,
  properties: { minutes: { type: "number" as const }, focus: { type: "string" as const } },
};
const TOOL = {
  name: "propose_plan",
  description: "Propose a session plan",
  inputSchema: PLAN_SCHEMA as Record<string, unknown>,
};

const STEP_PROMPT: StepCallOptions["prompt"] = [
  { role: "system", content: REQ.system },
  { role: "user", content: [{ type: "text", text: REQ.prompt }] },
];
const STEP_TOOL = {
  type: "function" as const,
  name: "propose_plan",
  description: "Propose a session plan",
  inputSchema: PLAN_SCHEMA,
};

/** One `ai.step`-style model call; resolves to every part of the stream, in order. */
async function stepParts(
  model: StepModel,
  o: Partial<StepCallOptions> = {},
): Promise<StepStreamPart[]> {
  const res = await model.doStream({ prompt: STEP_PROMPT, maxOutputTokens: 300, ...o });
  const parts: StepStreamPart[] = [];
  const reader = res.stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
  }
  return parts;
}

const finishOf = (parts: StepStreamPart[]) =>
  parts.find((p): p is Extract<StepStreamPart, { type: "finish" }> => p.type === "finish");

const textOf = (parts: StepStreamPart[]) =>
  parts
    .filter((p): p is Extract<StepStreamPart, { type: "text-delta" }> => p.type === "text-delta")
    .map((p) => p.delta)
    .join("");

async function drain(out: ReturnType<TextEngine["stream"]>): Promise<string> {
  let text = "";
  for await (const d of out.deltas) text += d;
  return text;
}

interface Raised extends Error {
  statusCode?: number;
  isRetryable?: boolean;
  reason?: string;
  errors?: unknown[];
  lastError?: Raised;
}

/** The error a call rejects with (the test fails when it does not reject). */
async function failure(p: PromiseLike<unknown>): Promise<Raised> {
  const e = await p.then(
    () => {
      throw new Error("expected the call to fail");
    },
    (x: unknown) => x,
  );
  return e as Raised;
}

describe("Bedrock Mantle: a plain answer", () => {
  it("generate returns the text, no tool call and the provider's token counts", async () => {
    const x = exchange("plain-answer");
    expect(await x.engine().generate(REQ)).toEqual({
      text: "Start with rondos.",
      toolCalls: [],
      usage: { inputTokens: 25, outputTokens: 8 },
    });
    expect(x.calls()).toBe(1);
  });

  it("stream gives the same text as deltas, the same usage, and its done promise resolves", async () => {
    const x = exchange("plain-answer");
    const out = x.engine().stream(REQ);
    expect(await drain(out)).toBe("Start with rondos.");
    expect(await out.usage).toEqual({ inputTokens: 25, outputTokens: 8 });
    await expect(out.done).resolves.toBeUndefined();
    // Streaming asks for the usage chunk, or the step could not be metered.
    expect(x.seen[0]).toMatchObject({
      stream: true,
      body: { stream_options: { include_usage: true } },
    });
  });

  it("the step path (doStream) yields text parts and a normal finish with the usage", async () => {
    const x = exchange("plain-answer");
    const parts = await stepParts(x.model());
    expect(textOf(parts)).toBe("Start with rondos.");
    const finish = finishOf(parts);
    expect(finish?.finishReason.unified).toBe("stop");
    expect(stepUsage(finish!.usage)).toEqual({
      inputTokens: 25,
      outputTokens: 8,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      serverToolUses: 0,
    });
  });

  it("goes to the Region's Mantle endpoint with the key as a bearer token, never in the body", async () => {
    const x = exchange("plain-answer");
    await x.engine().generate(REQ);
    expect(x.seen).toHaveLength(1);
    expect(x.seen[0]).toMatchObject({ region: BEDROCK_REGION, bearer: true, stream: false });
    const body = JSON.stringify(x.seen[0]!.body);
    expect(body).not.toContain(KEY);
    expect(body).toContain(REQ.system);
    expect(body).toContain(REQ.prompt);
    expect(x.seen[0]!.body).toMatchObject({ model: BEDROCK_MODEL, max_tokens: 300 });
    // Bedrock's Region is its endpoint: no Claude-API-only option may reach it.
    expect(body).not.toMatch(/inferenceGeo|inference_geo|fallbacks|cache_control|cachePoint/);
  });
});

describe("Bedrock Mantle: a tool call with JSON arguments", () => {
  it("generate returns the call (name, arguments as a JSON string) and no text", async () => {
    const x = exchange("tool-call");
    const r = await x.engine().generate({ ...REQ, tools: [TOOL] });
    expect(r.text).toBe("");
    expect(r.toolCalls).toHaveLength(1);
    expect(r.toolCalls[0]!.name).toBe("propose_plan");
    expect(JSON.parse(r.toolCalls[0]!.input)).toEqual({ minutes: 15, focus: "rondos" });
    expect(r.usage).toEqual({ inputTokens: 40, outputTokens: 31 });
    // The tool reached the provider as a Chat Completions function, chosen by the model.
    expect(x.seen[0]!.body).toMatchObject({
      tools: [{ type: "function", function: { name: "propose_plan" } }],
      tool_choice: "auto",
    });
  });

  it("the step path assembles the streamed argument fragments into one call and finishes tool-calls", async () => {
    const x = exchange("tool-call");
    const parts = await stepParts(x.model(), { tools: [STEP_TOOL], toolChoice: { type: "auto" } });
    const calls = parts.filter(
      (p): p is Extract<StepStreamPart, { type: "tool-call" }> => p.type === "tool-call",
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]!.toolName).toBe("propose_plan");
    expect(JSON.parse(calls[0]!.input)).toEqual({ minutes: 15, focus: "rondos" });
    expect(finishOf(parts)?.finishReason.unified).toBe("tool-calls");
  });
});

describe("Bedrock Mantle: a refusal (finish_reason content_filter)", () => {
  it("generate rejects with ModelRefusedError, never an empty answer, and is not retried", async () => {
    const x = exchange("refusal");
    const e = await failure(x.engine().generate(REQ));
    expect(e).toBeInstanceOf(ModelRefusedError);
    expect(x.calls()).toBe(1);
  });

  it("stream ends with no text and done rejects with ModelRefusedError", async () => {
    const x = exchange("refusal");
    const out = x.engine().stream(REQ);
    expect(await drain(out)).toBe("");
    await expect(out.done).rejects.toBeInstanceOf(ModelRefusedError);
  });

  it("the step path ends with finish reason content-filter", async () => {
    const x = exchange("refusal");
    expect(finishOf(await stepParts(x.model()))?.finishReason.unified).toBe("content-filter");
  });
});

describe("Bedrock Mantle: usage with cached prompt tokens", () => {
  // prompt_tokens is the TOTAL: 612 uncached + 4,000 read from the cache; 85 out.
  const TOTAL = 4612;

  it("generate reports inputTokens as the total (cache included)", async () => {
    const x = exchange("usage-cache");
    expect((await x.engine().generate(REQ)).usage).toEqual({
      inputTokens: TOTAL,
      outputTokens: 85,
    });
  });

  it("the step path splits out the cache read (no cache write field on Chat Completions)", async () => {
    const x = exchange("usage-cache");
    expect(stepUsage(finishOf(await stepParts(x.model()))!.usage)).toEqual({
      inputTokens: TOTAL,
      outputTokens: 85,
      cacheReadTokens: 4000,
      cacheWriteTokens: 0,
      serverToolUses: 0,
    });
  });

  it("the metered tokens price the cached part once, at the Region's GLM-5 price", async () => {
    const x = exchange("usage-cache");
    const u = stepUsage(finishOf(await stepParts(x.model()))!.usage);
    expect(meteredTokens(u)).toEqual({ ...u, inputTokens: 612 });
    const o = { provider: "bedrock", geo: "us", region: BEDROCK_REGION };
    const p = priceOf(BEDROCK_MODEL, new Date(), BEDROCK_REGION);
    expect(p).not.toBeNull();
    // No inference-location multiplier on Bedrock: its Region is the endpoint.
    const expected = Math.round(
      (612 * p!.input + 85 * p!.output + 4000 * p!.cacheRead) / 1_000_000,
    );
    expect(costMicros(BEDROCK_MODEL, meteredTokens(u), o)).toMatchObject({
      costMicros: expected,
      priced: true,
    });
  });
});

/** The HTTP errors the adapter turns into a raw error, with what the engine's log would read. */
const HTTP_ERRORS: {
  fixture: string;
  status: number;
  retryable: boolean;
  type: string;
  /** The AWS exception name in the `x-amzn-errortype` header. */
  exception: string;
  kind: ProviderFailureKind;
}[] = [
  {
    fixture: "throttled-429",
    status: 429,
    retryable: true,
    type: "rate_limit_error",
    exception: "ThrottlingException",
    kind: "other",
  },
  {
    fixture: "unavailable-503",
    status: 503,
    retryable: true,
    type: "service_unavailable",
    exception: "ServiceUnavailableException",
    kind: "other",
  },
  {
    fixture: "server-error-500",
    status: 500,
    retryable: true,
    type: "internal_error",
    exception: "InternalServerException",
    kind: "other",
  },
  {
    fixture: "key-rejected-401",
    status: 401,
    retryable: false,
    type: "authentication_error",
    exception: "UnauthorizedException",
    kind: "key_rejected",
  },
  {
    fixture: "access-denied-403",
    status: 403,
    retryable: false,
    type: "permission_error",
    exception: "AccessDeniedException",
    kind: "model_unavailable",
  },
  {
    fixture: "model-not-found-404",
    status: 404,
    retryable: false,
    type: "not_found_error",
    exception: "ResourceNotFoundException",
    kind: "model_unavailable",
  },
  {
    fixture: "operation-not-allowed-400",
    status: 400,
    retryable: false,
    type: "invalid_request_error",
    exception: "ValidationException",
    kind: "model_unavailable",
  },
  {
    fixture: "invalid-request-400",
    status: 400,
    retryable: false,
    type: "invalid_request_error",
    exception: "ValidationException",
    kind: "other",
  },
];

describe("Bedrock Mantle: HTTP errors, raw, on the step path (doStream)", () => {
  it.each(HTTP_ERRORS)(
    "$fixture: an AI_APICallError with status $status, retryable $retryable, classified $kind",
    async (c) => {
      const x = exchange(c.fixture);
      const e = await failure(x.model().doStream({ prompt: STEP_PROMPT, maxOutputTokens: 300 }));
      expect(e.name).toBe("AI_APICallError");
      expect(e.statusCode).toBe(c.status);
      expect(e.isRetryable).toBe(c.retryable);
      const f = providerFailure(e);
      expect(f.status).toBe(c.status);
      expect(f.type).toBe(c.type);
      expect(bedrockExceptionName(e)).toBe(c.exception);
      expect(classifyProviderFailure(f)).toBe(c.kind);
      // What the engine logs and answers never carries the question or the child's name.
      expect(JSON.stringify(f)).not.toContain("Maya");
      expect(JSON.stringify(f)).not.toContain(REQ.system);
      expect(x.calls()).toBe(1);
    },
  );
});

describe("Bedrock Mantle: a one-shot call with maxRetries 0 makes one attempt", () => {
  it.each(HTTP_ERRORS.filter((c) => c.retryable))(
    "$fixture: the AI_APICallError itself, no retry (status $status), the exception name still read",
    async (c) => {
      const x = exchange(c.fixture, fast);
      const e = await failure(x.engine().generate({ ...REQ, maxRetries: 0 }));
      expect(e.name).toBe("AI_APICallError");
      expect(e.statusCode).toBe(c.status);
      expect(bedrockExceptionName(e)).toBe(c.exception);
      expect(x.calls()).toBe(1);
    },
  );

  it("the stream of a call with maxRetries 0 makes one attempt too", async () => {
    const x = exchange("throttled-429", fast);
    const out = x.engine().stream({ ...REQ, maxRetries: 0 });
    await expect(drain(out)).rejects.toMatchObject({ name: "AI_APICallError", statusCode: 429 });
    expect(x.calls()).toBe(1);
  });

  it.each(HTTP_ERRORS.filter((c) => c.retryable))(
    "$fixture: the stream rejects with the AI_APICallError itself, no retry, the exception name read (status $status)",
    async (c) => {
      const x = exchange(c.fixture, fast);
      const e = await failure(drain(x.engine().stream({ ...REQ, maxRetries: 0 })));
      expect(e.name).toBe("AI_APICallError");
      expect(e.statusCode).toBe(c.status);
      expect(bedrockExceptionName(e)).toBe(c.exception);
      expect(x.calls()).toBe(1);
    },
  );
});

describe("Bedrock Mantle: HTTP errors, raw, on the one-shot path (stream)", () => {
  // The SDK's textStream drops an error part and ends empty; the engine's stream throws it, so
  // api.ts sees the failure (and the tier's fallback runs) instead of an empty answer.
  it.each(HTTP_ERRORS.filter((c) => c.retryable))(
    "$fixture: retried twice, then an AI_RetryError whose last error is the AI_APICallError (status $status)",
    async (c) => {
      const x = exchange(c.fixture, fast);
      const e = await failure(drain(x.engine().stream(REQ)));
      expect(e.name).toBe("AI_RetryError");
      expect(e.reason).toBe("maxRetriesExceeded");
      expect(e.errors).toHaveLength(3);
      expect(e.lastError?.name).toBe("AI_APICallError");
      expect(e.lastError?.statusCode).toBe(c.status);
      expect(classifyProviderFailure(providerFailure(e.lastError))).toBe(c.kind);
      expect(x.calls()).toBe(3);
    },
  );

  it.each(HTTP_ERRORS.filter((c) => !c.retryable))(
    "$fixture: never retried, the AI_APICallError itself (status $status, classified $kind)",
    async (c) => {
      const x = exchange(c.fixture);
      const e = await failure(drain(x.engine().stream(REQ)));
      expect(e.name).toBe("AI_APICallError");
      expect(e.statusCode).toBe(c.status);
      expect(classifyProviderFailure(providerFailure(e))).toBe(c.kind);
      expect(x.calls()).toBe(1);
    },
  );

  it("an error object before any output rejects the stream with its status, never an empty answer", async () => {
    const x = exchange("stream-error-first-event", fast);
    const out = x.engine().stream({ ...REQ, maxRetries: 0 });
    let text = "";
    const e = await failure(
      (async () => {
        for await (const d of out.deltas) text += d;
      })(),
    );
    expect(text).toBe("");
    expect(e.statusCode).toBe(429);
  });

  it("an error object after some text keeps the text, then rejects the stream with its status", async () => {
    const x = exchange("stream-error-midstream");
    const out = x.engine().stream({ ...REQ, maxRetries: 0 });
    let text = "";
    const e = await failure(
      (async () => {
        for await (const d of out.deltas) text += d;
      })(),
    );
    expect(text).toBe("Start with");
    expect(e.statusCode).toBe(429);
  });
});

describe("Bedrock Mantle: HTTP errors, raw, on the one-shot path (generate)", () => {
  it.each(HTTP_ERRORS.filter((c) => c.retryable))(
    "$fixture: retried twice, then an AI_RetryError whose last error is the AI_APICallError (status $status)",
    async (c) => {
      const x = exchange(c.fixture, fast);
      const e = await failure(x.engine().generate(REQ));
      expect(e.name).toBe("AI_RetryError");
      expect(e.reason).toBe("maxRetriesExceeded");
      expect(e.errors).toHaveLength(3);
      expect(e.lastError?.name).toBe("AI_APICallError");
      expect(e.lastError?.statusCode).toBe(c.status);
      expect(classifyProviderFailure(providerFailure(e.lastError))).toBe(c.kind);
      expect(x.calls()).toBe(3);
    },
  );

  it.each(HTTP_ERRORS.filter((c) => !c.retryable))(
    "$fixture: never retried, the AI_APICallError itself (status $status, classified $kind)",
    async (c) => {
      const x = exchange(c.fixture);
      const e = await failure(x.engine().generate(REQ));
      expect(e.name).toBe("AI_APICallError");
      expect(e.statusCode).toBe(c.status);
      expect(classifyProviderFailure(providerFailure(e))).toBe(c.kind);
      expect(x.calls()).toBe(1);
    },
  );
});

describe("Bedrock Mantle: no answer at all (timeout, dropped connection)", () => {
  it("a timeout is the abort error itself (name TimeoutError, no status), never retried", async () => {
    const x = exchange("timeout");
    const e = await failure(x.engine().generate(REQ));
    expect(e.name).toBe("TimeoutError");
    expect(e.statusCode).toBeUndefined();
    expect(x.calls()).toBe(1);
    const f = providerFailure(e);
    expect(f).toMatchObject({ status: 0, type: null });
    expect(classifyProviderFailure(f)).toBe("other");
  });

  it("a timeout on the step path is the same abort error", async () => {
    const x = exchange("timeout");
    const e = await failure(x.model().doStream({ prompt: STEP_PROMPT, maxOutputTokens: 300 }));
    expect(e.name).toBe("TimeoutError");
    expect(x.calls()).toBe(1);
  });

  it("a dropped connection on the step path is a retryable AI_APICallError with no status", async () => {
    const x = exchange("network-error");
    const e = await failure(x.model().doStream({ prompt: STEP_PROMPT, maxOutputTokens: 300 }));
    expect(e.name).toBe("AI_APICallError");
    expect(e.statusCode).toBeUndefined();
    expect(e.isRetryable).toBe(true);
    expect(providerFailure(e).status).toBe(0);
    expect(x.calls()).toBe(1);
  });
});

describe("Bedrock Mantle: errors that arrive inside a 200 stream (step path)", () => {
  it("an error object before any output is thrown from the call with its status (429, retryable)", async () => {
    const x = exchange("stream-error-first-event");
    const e = await failure(x.model().doStream({ prompt: STEP_PROMPT, maxOutputTokens: 300 }));
    expect(e.name).toBe("AI_APICallError");
    expect(e.statusCode).toBe(429);
    expect(e.isRetryable).toBe(true);
    const f = providerFailure(e);
    expect(f.status).toBe(429);
    expect(classifyProviderFailure(f)).toBe("other");
    expect(JSON.stringify(f)).not.toContain("Maya");
  });

  it("an error object after some text is an error part with the status, retryable", async () => {
    const x = exchange("stream-error-midstream");
    const parts = await stepParts(x.model());
    expect(textOf(parts)).toBe("Start with");
    const err = parts.find(
      (p): p is Extract<StepStreamPart, { type: "error" }> => p.type === "error",
    );
    expect(err?.error).toMatchObject({ statusCode: 429, isRetryable: true });
    // ai.step throws this part's error into logFailure, which reads the status the same way.
    expect(providerFailure(err?.error).status).toBe(429);
    expect(finishOf(parts)?.finishReason.unified).toBe("error");
  });
});
