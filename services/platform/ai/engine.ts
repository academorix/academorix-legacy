import { createAmazonBedrock } from "@ai-sdk/amazon-bedrock";
import { createAnthropic } from "@ai-sdk/anthropic";
import { generateText, streamText, type LanguageModel } from "ai";
import { APIError } from "encore.dev/api";

import { assertFakesAllowed, onRestore } from "../../lib/fakes";

import {
  BEDROCK_REGION,
  MODEL_ID,
  PROVIDER_SECRET,
  isTestEnv,
  providerKey,
  type AiProvider,
} from "./config";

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
}

export interface EngineUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface TextEngine {
  provider: string;
  model: string;
  generate(r: EngineRequest): Promise<{ text: string; usage: EngineUsage }>;
  stream(r: EngineRequest): { deltas: AsyncIterable<string>; usage: Promise<EngineUsage> };
}

const usageOf = (u: { inputTokens?: number; outputTokens?: number } | undefined): EngineUsage => ({
  inputTokens: u?.inputTokens ?? 0,
  outputTokens: u?.outputTokens ?? 0,
});

function model(p: AiProvider, apiKey: string): LanguageModel {
  return p === "bedrock"
    ? createAmazonBedrock({ region: BEDROCK_REGION, apiKey })(MODEL_ID.bedrock)
    : createAnthropic({ apiKey })(MODEL_ID.anthropic);
}

/** The fake: `[test model] <prompt>` — deterministic, token counts = word counts. */
export const FAKE_PREFIX = "[test model] ";
export function fakeEngine(): TextEngine {
  const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
  const answer = (r: EngineRequest) => `${FAKE_PREFIX}${r.prompt}`;
  return {
    provider: "test",
    model: "test-echo",
    generate: async (r) => ({
      text: answer(r),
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

let override: TextEngine | null = null;

/**
 * The one test seam (docs/plans/provider-fakes.md): swap the text engine (`fakeAi()`). Refuses
 * outside `encore test` and PR previews.
 */
export function overrideEngine(impl: TextEngine) {
  assertFakesAllowed("overrideEngine");
  override = impl;
  onRestore(restoreEngine);
}

export const restoreEngine = () => {
  override = null;
};

export function engineFor(p: AiProvider): TextEngine {
  if (override) return override;
  if (isTestEnv()) return fakeEngine();
  const apiKey = providerKey(p);
  if (!apiKey)
    throw APIError.failedPrecondition(
      `AI provider ${p} is not configured: set the ${PROVIDER_SECRET[p]} secret`,
    );
  const m = model(p, apiKey);
  return {
    provider: p,
    model: MODEL_ID[p],
    generate: async (r) => {
      const res = await generateText({
        model: m,
        system: r.system,
        prompt: r.prompt,
        maxOutputTokens: r.maxOutputTokens,
      });
      return { text: res.text, usage: usageOf(res.usage) };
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
