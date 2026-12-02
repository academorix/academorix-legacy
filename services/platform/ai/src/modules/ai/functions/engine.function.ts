import type * as BedrockSdk from "@ai-sdk/amazon-bedrock";
import type * as BedrockMantleSdk from "@ai-sdk/amazon-bedrock/mantle";
import type * as AnthropicSdk from "@ai-sdk/anthropic";
import type * as AiSdk from "ai";
import type { LanguageModel, ToolSet } from "ai";

import { converseFetch, echoConverse } from "#lib/ai/bedrock-converse-fake";
import {
  echoMantle,
  mantleFetch,
  type MantleScript,
  type MantleSeen,
} from "#lib/ai/bedrock-mantle-fake";
import { BEDROCK_REGION, bedrockAdapterOf, type BedrockAdapter } from "./bedrock-policy.function";
import { liveLegalVersion, routeOf, routeRefusalOf } from "./bedrock-route-gate.function";
import {
  MODEL_ID,
  PROVIDER_SECRET,
  isTestEnv,
  providerKey,
  usesFakeEngine,
  type AiProvider,
} from "../services/config.service";
import { IMAGE_TEXT_ONLY_REFUSED, imagesFitModel, type EngineImage } from "./image-input.function";
import { DEFAULT_INFERENCE_GEO, type InferenceGeo } from "./inference-geo.function";
import { redactPii } from "./redact.function";
import { coded } from "#lib/errors";
import { lazyRequire } from "#lib/lazy-require";
import { assertFakesAllowed } from "#lib/provider-mode";
import {
  supportsFallbacks,
  type StepCallOptions,
  type StepModel,
  type StepStreamPart,
} from "./step-call.function";

// The SDKs load on the first model call, not at startup (ACA-2096: one 512 MiB process).
const aiSdk = lazyRequire<typeof AiSdk>("ai");
const bedrockMantleSdk = lazyRequire<typeof BedrockMantleSdk>("@ai-sdk/amazon-bedrock/mantle");
const bedrockSdk = lazyRequire<typeof BedrockSdk>("@ai-sdk/amazon-bedrock");
const anthropicSdk = lazyRequire<typeof AnthropicSdk>("@ai-sdk/anthropic");

/*
 * The text engine: one call shape over the Vercel AI SDK core, whichever provider the academy
 * uses — the Claude API through `@ai-sdk/anthropic` (no AI Gateway), or Z.ai GLM-5 on Amazon
 * Bedrock through `@ai-sdk/amazon-bedrock/mantle` (the OpenAI-compatible Chat Completions API on
 * the `bedrock-mantle` endpoint in eu-north-1,
 * the Bedrock API key as the bearer token). Under `encore test` a deterministic fake answers
 * instead (it echoes what it was sent, so tests can assert exactly what would have reached a
 * provider) — selected only by the test environment, never by input. Bedrock's fake is the real
 * Bedrock Mantle SDK over a Mantle-shaped `fetch` (platform/service-kit/ai/bedrock-mantle-fake.ts), so its request
 * and tool-call mapping are tested too.
 */

export interface EngineRequest {
  system: string;
  prompt: string;
  maxOutputTokens: number;
  /** Product-defined tools (input schema already parsed); when set the model must call one. */
  tools?: readonly EngineTool[];
  /**
   * Images for the model (image-input.ts: shape and consent already checked). Sent only to a model
   * that takes images: any other model refuses the call before the SDK is reached (`sdkEngine`).
   */
  images?: readonly EngineImage[];
  /**
   * The AI SDK's retries for this call; absent = the SDK's default (2). api.ts sets 0 for a call
   * that has a Bedrock model fallback, so it falls back after one attempt as ai.step does.
   */
  maxRetries?: number;
}

export interface EngineTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface EngineToolCall {
  name: string;
  /** The tool input as the model produced it (JSON). The product validates it. */
  input: string;
}

export interface EngineUsage {
  inputTokens: number;
  outputTokens: number;
  /** Prompt-cache reads / writes and server tool uses (ai.step); 0 when absent. */
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  serverToolUses?: number;
}

export interface TextEngine {
  provider: string;
  model: string;
  generate(
    r: EngineRequest,
  ): Promise<{ text: string; toolCalls: EngineToolCall[]; usage: EngineUsage }>;
  stream(r: EngineRequest): {
    deltas: AsyncIterable<string>;
    usage: Promise<EngineUsage>;
    /** Rejects with ModelRefusedError when the model declined (after the deltas). */
    done: Promise<void>;
  };
}

/**
 * The model declined the request (Messages API `stop_reason: "refusal"`, which the AI SDK
 * reports as finishReason "content-filter"). Never returned as an empty answer: api.ts turns it
 * into one stable, localisable refusal.
 */
export class ModelRefusedError extends Error {
  constructor() {
    super("the model declined this request");
    this.name = "ModelRefusedError";
  }
}

const refused = (finishReason: string | undefined) => finishReason === "content-filter";

const usageOf = (u: { inputTokens?: number; outputTokens?: number } | undefined): EngineUsage => ({
  inputTokens: u?.inputTokens ?? 0,
  outputTokens: u?.outputTokens ?? 0,
});

/**
 * The provider model. Bedrock: the Mantle endpoint's Chat Completions API
 * (`https://bedrock-mantle.{region}.api.aws/v1/chat/completions`) with the Bedrock API key as the
 * bearer token. Not the Converse API on `bedrock-runtime`: there Z.ai GLM-5 answers
 * "Operation not allowed" (400 ValidationException) for our AWS account, whose on-demand Converse
 * quota for GLM-5 is 0 and not adjustable, while Mantle serves it in the same Region (26 Nov
 * 2026). Same model, same Region. The key is always non-empty here (checked by the callers):
 * with an empty key the SDK would fall back to environment credentials, which this app never uses.
 */
function model(
  p: AiProvider,
  apiKey: string,
  modelId: string,
  region: string,
  fetchImpl?: typeof fetch,
): LanguageModel {
  const f = fetchImpl ? { fetch: fetchImpl } : {};
  return p === "bedrock"
    ? bedrockModel(bedrockAdapterOf(modelId), { region, apiKey, modelId, ...f })
    : anthropicSdk().createAnthropic({ apiKey, ...f })(modelId);
}

/**
 * A Bedrock model through the adapter its catalogue entry names (bedrock-offers.ts
 * `BEDROCK_MODEL_INFO`, ACA-2616): "mantle" (every offered model: Chat Completions on
 * `bedrock-mantle`) or "converse" (the Converse API on `bedrock-runtime`, which Anthropic's Claude
 * needs in the EU, through its EU geo profile id). Both take the same Bedrock API key as the bearer
 * token, so adding a Converse model is data only (its entry, offer and price), never a new path.
 */
export function bedrockModel(
  adapter: BedrockAdapter,
  o: { region: string; apiKey: string; modelId: string; fetch?: typeof fetch },
): LanguageModel {
  const f = o.fetch ? { fetch: o.fetch } : {};
  return adapter === "converse"
    ? bedrockSdk().createAmazonBedrock({ region: o.region, apiKey: o.apiKey, ...f })(o.modelId)
    : bedrockMantleSdk()
        .createBedrockMantle({ region: o.region, apiKey: o.apiKey, ...f })
        .chat(o.modelId);
}

/** Tests only: what the fake Bedrock answers (null = the echo). */
let mantleOverride: ((seen: MantleSeen) => MantleScript) | null = null;

/**
 * The Bedrock test seam (fake-ai.ts `scriptBedrock`): while set, Bedrock calls run the real
 * Bedrock Mantle SDK over the Mantle-shaped fake, ahead of `overrideEngine` / `overrideStepModel`.
 * Refuses outside `test`.
 */
export function overrideBedrockMantle(next: ((seen: MantleSeen) => MantleScript) | null) {
  if (next && !isTestEnv()) throw new Error("overrideBedrockMantle is for tests only");
  mantleOverride = next;
}

/**
 * The fake Bedrock model under `encore test` (never a real key: the fake checks the shape only):
 * the real SDK of the model's adapter over that endpoint's fake.
 */
function fakeBedrockModel(modelId: string, region: string): LanguageModel {
  const fake =
    bedrockAdapterOf(modelId) === "converse"
      ? converseFetch(echoConverse)
      : mantleFetch(mantleOverride ?? echoMantle);
  return model("bedrock", "test", modelId, region, fake);
}

/**
 * The fake: `[test model] <prompt>` — deterministic, token counts = word counts. With tools it
 * calls the first one, with the prompt's last line as input when that is a JSON object (so a
 * test can script the call) and `{}` otherwise.
 */
export const FAKE_PREFIX = "[test model] ";
export function fakeToolCalls(r: EngineRequest): EngineToolCall[] {
  const first = r.tools?.[0];
  if (!first) return [];
  const last = r.prompt.trim().split("\n").at(-1) ?? "";
  try {
    const v: unknown = JSON.parse(last);
    if (v && typeof v === "object" && !Array.isArray(v))
      return [{ name: first.name, input: JSON.stringify(v) }];
  } catch {
    // not scripted
  }
  return [{ name: first.name, input: "{}" }];
}
export function fakeEngine(): TextEngine {
  const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
  const answer = (r: EngineRequest) => `${FAKE_PREFIX}${r.prompt}`;
  return {
    provider: "test",
    model: "test-echo",
    generate: async (r) => ({
      text: r.tools?.length ? "" : answer(r),
      toolCalls: fakeToolCalls(r),
      usage: { inputTokens: words(r.system) + words(r.prompt), outputTokens: words(answer(r)) },
    }),
    stream(r) {
      const parts = answer(r).match(/\S+\s*/g) ?? [];
      return {
        deltas: (async function* () {
          for (const p of parts) yield p;
        })(),
        usage: Promise.resolve({
          inputTokens: words(r.system) + words(r.prompt),
          outputTokens: parts.length,
        }),
        done: Promise.resolve(),
      };
    },
  };
}

/**
 * A provider failure for the log: the HTTP status (0 when there was none, e.g. a network error)
 * and the provider's message, redacted and capped. Never the prompt or the output.
 */
export function providerFailure(e: unknown): {
  status: number;
  /** The provider's error type (e.g. "billing_error"), from its JSON body; null if none. */
  type: string | null;
  message: string;
} {
  const code = (e as { statusCode?: unknown } | null)?.statusCode;
  let raw = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  let type: string | null = null;
  const body = (e as { responseBody?: unknown } | null)?.responseBody;
  if (typeof body === "string") {
    try {
      const parsed = JSON.parse(body) as {
        error?: { type?: unknown; message?: unknown };
        message?: unknown;
      };
      const t = parsed.error?.type;
      type = typeof t === "string" ? t.slice(0, 40) : null;
      // Bedrock Mantle parses errors as OpenAI's `{ error: { message } }`; a Bedrock-style
      // `{ message }` body leaves only the status text in the SDK's message, so keep the body's
      // (for the reason code only: it is never logged).
      const m = parsed.error?.message ?? parsed.message;
      if (typeof m === "string" && !raw.includes(m)) raw = `${raw} (${m})`;
    } catch {
      type = null;
    }
  }
  // Bedrock's body is `{ message }` only; its exception name (ValidationException, …) is in the
  // `x-amzn-errortype` header, before the first ":". A name, never the provider's text.
  if (type === null) {
    const headers = (e as { responseHeaders?: unknown } | null)?.responseHeaders;
    const amzn =
      headers && typeof headers === "object"
        ? (headers as Record<string, unknown>)["x-amzn-errortype"]
        : undefined;
    const name = typeof amzn === "string" ? amzn.split(":")[0]!.trim() : "";
    type = /^[A-Za-z]{1,40}$/.test(name) ? name : null;
  }
  return {
    status: typeof code === "number" ? code : 0,
    type,
    message: redactPii(raw).text.slice(0, 300),
  };
}

/** One field of an unknown value, read without a cast; undefined for a non-object. */
function fieldOf(v: unknown, key: string): unknown {
  return typeof v === "object" && v !== null ? Reflect.get(v, key) : undefined;
}

/**
 * The Bedrock exception name behind a failure (AccessDeniedException, ThrottlingException, ...):
 * the `x-amzn-errortype` header of the error, cut at the first ":", read through an AI SDK
 * RetryError's last error and a wrapped error's cause. Bedrock Mantle answers in OpenAI's body
 * shape, so `providerFailure(e).type` is the generic body type (`permission_error`,
 * `rate_limit_error`); the operator's Bedrock checks show this name instead. A name, never the
 * provider's text; null when there is no such header (a network error, a timeout, another
 * provider) or it is not a plain name.
 */
export function bedrockExceptionName(e: unknown): string | null {
  let cur: unknown = e;
  for (let depth = 0; depth < 4 && typeof cur === "object" && cur !== null; depth++) {
    const raw = fieldOf(fieldOf(cur, "responseHeaders"), "x-amzn-errortype");
    const name = typeof raw === "string" ? (raw.split(":").at(0) ?? "").trim() : "";
    if (/^[A-Za-z]{1,40}$/.test(name)) return name;
    cur = fieldOf(cur, "lastError") ?? fieldOf(cur, "cause");
  }
  return null;
}

let engineOverride: TextEngine | null = null;

/**
 * The test seam (provider-fakes brief): `fakeAi()` swaps the engine. Refuses outside `encore
 * test` and previews.
 */
export function overrideEngine(impl: TextEngine | null) {
  if (impl) assertFakesAllowed("overrideEngine");
  engineOverride = impl;
}

/**
 * Anthropic API request options. `inference_geo`: where inference runs ("us" by owner decision,
 * see inference-geo.ts). `fallbacks: "default"` (server-side fallback, beta added by the SDK):
 * when the model's safety classifiers decline a turn, the API retries it on Anthropic's
 * recommended fallback model; a refusal that survives that is still a refusal. Bedrock has
 * neither (provider-features.ts): its Region is the endpoint (eu-north-1).
 */
function providerOptionsFor(p: AiProvider, geo: InferenceGeo, modelId: string) {
  // A Haiku-class model (the small tier, item 8) has no server-side fallback (C8).
  return p === "anthropic"
    ? {
        providerOptions: {
          anthropic: supportsFallbacks(modelId)
            ? { fallbacks: "default" as const, inferenceGeo: geo }
            : { inferenceGeo: geo },
        },
      }
    : {};
}

/**
 * The AI route gate (bedrock-route-gate.ts, ACA-2616 r3) as a refusal: throws `failed_precondition`
 * with the Ops sentence when the legal text in force does not name where this call would process
 * (Amazon Bedrock's Region, the Claude API's inference location), or when the legal version in
 * force has no approved list at all. Every environment; before any key is read or SDK loaded.
 */
export function assertRouteApproved(
  p: AiProvider,
  region: string | null | undefined,
  geo: InferenceGeo,
): void {
  const refusal = routeRefusalOf(routeOf(p, region, geo), liveLegalVersion());
  if (refusal) throw coded.failedPrecondition(refusal.code, refusal.message);
}

/**
 * The engine for a provider and model id. The model id comes from the `ai.<provider>.model`
 * flag (operator-set, read per call in api.ts); MODEL_ID is the default when none is given.
 * Every engine passes the AI route gate first (`assertRouteApproved`): nothing is built, faked
 * or called for a provider and place the legal text in force does not name.
 */
export function engineFor(
  p: AiProvider,
  modelId: string = MODEL_ID[p],
  geo: InferenceGeo = DEFAULT_INFERENCE_GEO,
  region: string = BEDROCK_REGION,
  /** The academy's own key (academy-keys.ts, AI-D11); absent = the platform's secret. */
  academyKey?: string,
): TextEngine {
  assertRouteApproved(p, region, geo);
  if (p === "bedrock" && mantleOverride && isTestEnv())
    return sdkEngine(p, fakeBedrockModel(modelId, region), modelId, geo);
  if (engineOverride) return engineOverride;
  if (usesFakeEngine())
    return p === "bedrock"
      ? sdkEngine(p, fakeBedrockModel(modelId, region), modelId, geo)
      : fakeEngine();
  const apiKey = academyKey ?? providerKey(p);
  if (!apiKey)
    throw coded.failedPrecondition(
      "ai_provider_is_not_configured_set_secret",
      `AI provider ${p} is not configured: set the ${PROVIDER_SECRET[p]} secret`,
    );
  return providerEngine(p, apiKey, modelId, geo, undefined, region);
}

/**
 * The real provider engine (the SDK call). `fetchImpl` is for the test that reads the request a
 * provider would receive (the US pin, `inference_geo`); production never passes one.
 */
export function providerEngine(
  p: AiProvider,
  apiKey: string,
  modelId: string,
  geo: InferenceGeo,
  fetchImpl?: typeof fetch,
  region: string = BEDROCK_REGION,
): TextEngine {
  return sdkEngine(p, model(p, apiKey, modelId, region, fetchImpl), modelId, geo);
}

/**
 * The prompt the SDK gets: the text alone, or (with images) one user message with the images first
 * and the text after them (Moonshot's model cards: images before text read best). Refuses an image
 * for a model that reads text only, the engine's last check (Idris r2): an image is NEVER sent to
 * a text-only model, whatever routed it here.
 */
export function promptFor(
  p: AiProvider,
  modelId: string,
  r: Pick<EngineRequest, "prompt" | "images">,
): AiSdk.ModelMessage[] | string {
  const images = r.images ?? [];
  if (!images.length) return r.prompt;
  if (!imagesFitModel(p, modelId, images))
    throw coded.failedPrecondition("ai_image_text_only_model", IMAGE_TEXT_ONLY_REFUSED);
  return [
    {
      role: "user",
      content: [
        ...images.map((i) => ({ type: "image" as const, image: i.data, mediaType: i.mediaType })),
        { type: "text" as const, text: r.prompt },
      ],
    },
  ];
}

/** The request's SDK retries when it sets them; otherwise the SDK's default. */
const retriesOf = (r: EngineRequest): { maxRetries?: number } =>
  r.maxRetries === undefined ? {} : { maxRetries: r.maxRetries };

/** The engine over an AI SDK model (the real providers, and Bedrock's SDK under its fake). */
function sdkEngine(
  p: AiProvider,
  m: LanguageModel,
  modelId: string,
  geo: InferenceGeo,
): TextEngine {
  return {
    provider: p,
    model: modelId,
    generate: async (r) => {
      const { generateText, jsonSchema, tool } = aiSdk();
      const tools: ToolSet | undefined = r.tools?.length
        ? Object.fromEntries(
            r.tools.map((t) => [
              t.name,
              tool({ description: t.description, inputSchema: jsonSchema(t.inputSchema) }),
            ]),
          )
        : undefined;
      // No `execute`: the SDK returns the calls and stops; the product applies them after review.
      // toolChoice "auto": current Claude models reject forced tool use (any / tool → 400); the
      // product's prompt names the tool and treats "no call" as an empty proposal.
      const prompt = promptFor(p, modelId, r);
      const res = await generateText({
        model: m,
        system: r.system,
        prompt,
        maxOutputTokens: r.maxOutputTokens,
        ...retriesOf(r),
        ...(tools ? { tools, toolChoice: "auto" as const } : {}),
        ...providerOptionsFor(p, geo, modelId),
      });
      if (refused(res.finishReason)) throw new ModelRefusedError();
      return {
        text: res.text,
        toolCalls: res.toolCalls.map((c) => ({
          name: c.toolName,
          input: JSON.stringify(c.input ?? {}),
        })),
        usage: usageOf(res.usage),
      };
    },
    stream(r) {
      const prompt = promptFor(p, modelId, r);
      const res = aiSdk().streamText({
        model: m,
        system: r.system,
        prompt,
        maxOutputTokens: r.maxOutputTokens,
        ...retriesOf(r),
        ...providerOptionsFor(p, geo, modelId),
      });
      const done = Promise.resolve(res.finishReason).then((f) => {
        if (refused(f)) throw new ModelRefusedError();
      });
      done.catch(() => undefined); // never an unhandled rejection when a caller stops early
      const usage = Promise.resolve(res.usage).then(usageOf);
      usage.catch(() => undefined); // a failed stream's usage is never awaited (api.ts meters 0)
      // The SDK's `textStream` drops an error part and ends as if the answer were empty, so a
      // throttle, an outage or a rejected key would reach api.ts as an empty answer and the tier's
      // fallback (`fallbackFor`) would never run. Read every part and throw the error part's error
      // itself (a RetryError when the SDK retried, the AI_APICallError when `maxRetries` is 0).
      const deltas = async function* (): AsyncGenerator<string> {
        for await (const part of res.fullStream) {
          if (part.type === "text-delta") yield part.text;
          else if (part.type === "error") throw part.error;
        }
      };
      return { deltas: deltas(), usage, done };
    },
  };
}

// --- ai.step: one model step for a product tool loop (step.ts) ---------------------------------

export { stepProviderOptions, supportsFallbacks } from "./step-call.function";

const stepParts = (parts: StepStreamPart[]): ReadableStream<StepStreamPart> =>
  new ReadableStream({
    start(c) {
      for (const p of parts) c.enqueue(p);
      c.close();
    },
  });

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** One finish part with word-count usage (the fakes' token counts). */
export function fakeFinish(
  reason: "stop" | "tool-calls" | "content-filter",
  input: number,
  output: number,
): StepStreamPart {
  return {
    type: "finish",
    finishReason: { unified: reason, raw: undefined },
    usage: {
      inputTokens: { total: input, noCache: input, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: output, text: output, reasoning: 0 },
    },
  };
}

/**
 * The fakes' input tokens for one attached file (ACA-1513): a real provider counts an image or a
 * PDF page as input tokens (about 1,600 for a 1,092 px square image), so the fake does the same
 * and an attachment's tokens reach the token-priced credits in tests.
 */
export const FAKE_ATTACHMENT_TOKENS = 1_600;

/**
 * The words the provider would read in a step call (system, user and tool text), plus
 * `FAKE_ATTACHMENT_TOKENS` per attached file (its signed URL is not counted as words).
 */
export function promptWords(o: StepCallOptions): number {
  let files = 0;
  const textOnly = o.prompt.map((m) => {
    if (m.role !== "user") return m;
    const kept = m.content.filter((c) => c.type !== "file");
    files += m.content.length - kept.length;
    return { ...m, content: kept };
  });
  return words(JSON.stringify(textOnly)) + files * FAKE_ATTACHMENT_TOKENS;
}

/**
 * The default fake step model: answers `[test model] <the last user text>` with no tool call,
 * like the one-shot fake engine. `fakeAi().scriptSteps()` replaces it with a scripted one.
 */
export function fakeStepModel(): StepModel {
  return {
    specificationVersion: "v4",
    provider: "test",
    modelId: "test-echo",
    supportedUrls: {},
    doGenerate: () => Promise.reject(new Error("the fake step model only streams")),
    doStream: async (o) => {
      const lastUser = [...o.prompt].reverse().find((m) => m.role === "user");
      const asked =
        lastUser?.role === "user"
          ? lastUser.content.map((c) => (c.type === "text" ? c.text : "")).join(" ")
          : "";
      const answer = `${FAKE_PREFIX}${asked}`;
      return {
        stream: stepParts([
          { type: "stream-start", warnings: [] },
          { type: "text-start", id: "t0" },
          { type: "text-delta", id: "t0", delta: answer },
          { type: "text-end", id: "t0" },
          fakeFinish("stop", promptWords(o), words(answer)),
        ]),
      };
    },
  };
}

export { stepParts as fakeStepStream };

let stepOverride: StepModel | null = null;

/** The test seam for steps (fake-ai.ts `scriptSteps`). Refuses outside `encore test` and previews. */
export function overrideStepModel(impl: StepModel | null) {
  if (impl) assertFakesAllowed("overrideStepModel");
  stepOverride = impl;
}

/**
 * The provider model a step runs on. Under `encore test` and in previews the fake (or a test's
 * scripted model) answers; it is selected only by the environment, never by input.
 */
export function stepModelFor(
  p: AiProvider,
  modelId: string = MODEL_ID[p],
  region: string = BEDROCK_REGION,
  /** The academy's own key (academy-keys.ts, AI-D11); absent = the platform's secret. */
  academyKey?: string,
): StepModel {
  if (p === "bedrock" && mantleOverride && isTestEnv())
    return fakeBedrockModel(modelId, region) as StepModel;
  if (stepOverride) return stepOverride;
  if (usesFakeEngine())
    return p === "bedrock" ? (fakeBedrockModel(modelId, region) as StepModel) : fakeStepModel();
  const apiKey = academyKey ?? providerKey(p);
  if (!apiKey)
    throw coded.failedPrecondition(
      "ai_provider_is_not_configured_set_secret",
      `AI provider ${p} is not configured: set the ${PROVIDER_SECRET[p]} secret`,
    );
  return model(p, apiKey, modelId, region) as StepModel;
}
