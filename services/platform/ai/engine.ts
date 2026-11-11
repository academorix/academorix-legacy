import { createAnthropic } from "@ai-sdk/anthropic";
import { generateText, jsonSchema, streamText, tool, type LanguageModel, type ToolSet } from "ai";
import { APIError } from "encore.dev/api";

import {
  BEDROCK_BASE_URL,
  MODEL_ID,
  PROVIDER_SECRET,
  isTestEnv,
  providerKey,
  type AiProvider,
} from "./config";
import { redactPii } from "./redact";

/*
 * The text engine: one call shape over the Vercel AI SDK core, whichever provider the academy
 * uses. Under `encore test` a deterministic fake answers instead (it echoes what it was sent,
 * so tests can assert exactly what would have reached a provider) — it is selected only by the
 * test environment, never by input.
 */

export interface EngineRequest {
  system: string;
  prompt: string;
  maxOutputTokens: number;
  /** Product-defined tools (input schema already parsed); when set the model must call one. */
  tools?: readonly EngineTool[];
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
}

export interface TextEngine {
  provider: string;
  model: string;
  generate(
    r: EngineRequest,
  ): Promise<{ text: string; toolCalls: EngineToolCall[]; usage: EngineUsage }>;
  stream(r: EngineRequest): { deltas: AsyncIterable<string>; usage: Promise<EngineUsage> };
}

const usageOf = (u: { inputTokens?: number; outputTokens?: number } | undefined): EngineUsage => ({
  inputTokens: u?.inputTokens ?? 0,
  outputTokens: u?.outputTokens ?? 0,
});

function model(p: AiProvider, apiKey: string, modelId: string): LanguageModel {
  // Both speak the Anthropic Messages API; Bedrock serves the same shape on `bedrock-runtime`
  // (`/anthropic/v1`) with the EU geo profile model id (config.ts: not Mantle, not in-Region).
  return p === "bedrock"
    ? createAnthropic({ apiKey, baseURL: BEDROCK_BASE_URL })(modelId)
    : createAnthropic({ apiKey })(modelId);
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
      };
    },
  };
}

/**
 * A provider failure for the log: the HTTP status (0 when there was none, e.g. a network error)
 * and the provider's message, redacted and capped. Never the prompt or the output.
 */
export function providerFailure(e: unknown): { status: number; message: string } {
  const code = (e as { statusCode?: unknown } | null)?.statusCode;
  const raw = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  return {
    status: typeof code === "number" ? code : 0,
    message: redactPii(raw).text.slice(0, 300),
  };
}

let engineOverride: TextEngine | null = null;

/** The test seam (provider-fakes brief): `fakeAi()` swaps the engine. Refuses outside `test`. */
export function overrideEngine(impl: TextEngine | null) {
  if (impl && !isTestEnv()) throw new Error("overrideEngine is for tests only");
  engineOverride = impl;
}

/**
 * The engine for a provider and model id. The model id comes from the `ai.<provider>.model`
 * flag (operator-set, read per call in api.ts); MODEL_ID is the default when none is given.
 */
export function engineFor(p: AiProvider, modelId: string = MODEL_ID[p]): TextEngine {
  if (engineOverride) return engineOverride;
  if (isTestEnv()) return fakeEngine();
  const apiKey = providerKey(p);
  if (!apiKey)
    throw APIError.failedPrecondition(
      `AI provider ${p} is not configured: set the ${PROVIDER_SECRET[p]} secret`,
    );
  const m = model(p, apiKey, modelId);
  return {
    provider: p,
    model: modelId,
    generate: async (r) => {
      const tools: ToolSet | undefined = r.tools?.length
        ? Object.fromEntries(
            r.tools.map((t) => [
              t.name,
              tool({ description: t.description, inputSchema: jsonSchema(t.inputSchema) }),
            ]),
          )
        : undefined;
      // No `execute`: the SDK returns the calls and stops; the product applies them after review.
      const res = await generateText({
        model: m,
        system: r.system,
        prompt: r.prompt,
        maxOutputTokens: r.maxOutputTokens,
        ...(tools ? { tools, toolChoice: "required" as const } : {}),
      });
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
      const res = streamText({
        model: m,
        system: r.system,
        prompt: r.prompt,
        maxOutputTokens: r.maxOutputTokens,
      });
      return { deltas: res.textStream, usage: Promise.resolve(res.usage).then(usageOf) };
    },
  };
}
