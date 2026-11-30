import { fakeRecorder } from "@academorix/backend-kit/fake-recorder";

import type { MantleScript, MantleSeen } from "#lib/ai/bedrock-mantle-fake";
import {
  ModelRefusedError,
  fakeEngine,
  overrideBedrockMantle,
  fakeFinish,
  fakeStepStream,
  overrideEngine,
  overrideStepModel,
  promptWords,
  type EngineRequest,
} from "../modules/ai/functions/engine.function";
import type { StepCallOptions, StepStreamPart } from "../modules/ai/functions/step-call.function";

/*
 * AI fake for `encore test` (provider-fakes brief, step 2): every engine request is recorded
 * (after redaction — exactly what would have reached the provider) and answered by the
 * deterministic fake engine. `failNext(503)` makes the next call fail like a provider HTTP error
 * (`statusCode`), from `generate` or from the stream's deltas, as the real SDK does.
 * Usage: `const llm = fakeAi(); … llm.assertSent({ prompt: "week" }); afterEach(llm.restore)`.
 */
export interface AiMatch {
  /** Substring of the prompt. */
  prompt?: string;
  /** Substring of the system prompt. */
  system?: string;
  /** A tool offered to the model. */
  tool?: string;
}

const matches = (r: EngineRequest, m: AiMatch) =>
  (m.prompt === undefined || r.prompt.includes(m.prompt)) &&
  (m.system === undefined || r.system.includes(m.system)) &&
  (m.tool === undefined || !!r.tools?.some((t) => t.name === m.tool));

/** The Anthropic error type for a status, in the body shape the real SDK error carries. */
const ERROR_TYPE: Record<number, string> = {
  401: "authentication_error",
  402: "billing_error",
  403: "permission_error",
  404: "not_found_error",
  429: "rate_limit_error",
  529: "overloaded_error",
};
const providerError = (status: number) =>
  Object.assign(new Error(`fake provider error ${status}`), {
    name: "AI_APICallError",
    statusCode: status,
    responseBody: JSON.stringify({
      type: "error",
      error: { type: ERROR_TYPE[status] ?? "api_error", message: `fake ${status}` },
    }),
  });

/** One scripted model step for `scriptSteps` (ai.step). */
/** Web mode (item 11): sources the provider's web tools found, and how many searches ran. */
interface ScriptedWeb {
  sources?: { url: string; title?: string }[];
  searches?: number;
}
export type ScriptedStep =
  | ({ text: string; toolCalls?: { name: string; input: unknown }[] } & ScriptedWeb)
  | ({ toolCalls: { name: string; input: unknown }[]; text?: string } & ScriptedWeb)
  | { refuse: true }
  | { fail: number };

function scriptedParts(s: ScriptedStep, o: StepCallOptions, n: number): StepStreamPart[] {
  if ("fail" in s) throw providerError(s.fail);
  const parts: StepStreamPart[] = [{ type: "stream-start", warnings: [] }];
  let out = 0;
  if ("refuse" in s) return [...parts, fakeFinish("content-filter", promptWords(o), 0)];
  for (let i = 0; i < (s.searches ?? 0); i++)
    parts.push({
      type: "tool-call",
      toolCallId: `srv_${n}_${i}`,
      toolName: "web_search",
      input: JSON.stringify({ query: "scripted" }),
      providerExecuted: true,
    });
  (s.sources ?? []).forEach((src, i) =>
    parts.push({
      type: "source",
      sourceType: "url",
      id: `src_${n}_${i}`,
      url: src.url,
      ...(src.title ? { title: src.title } : {}),
    }),
  );
  if (s.text) {
    parts.push(
      { type: "text-start", id: `t${n}` },
      { type: "text-delta", id: `t${n}`, delta: s.text },
      { type: "text-end", id: `t${n}` },
    );
    out += s.text.split(/\s+/).filter(Boolean).length;
  }
  (s.toolCalls ?? []).forEach((c, i) => {
    const input = JSON.stringify(c.input ?? {});
    parts.push({ type: "tool-call", toolCallId: `call_${n}_${i}`, toolName: c.name, input });
    out += input.length;
  });
  return [...parts, fakeFinish(s.toolCalls?.length ? "tool-calls" : "stop", promptWords(o), out)];
}

export function fakeAi() {
  const base = fakeEngine();
  const rec = fakeRecorder<EngineRequest, AiMatch, number>("AI request", matches);
  let refuseNext = false;
  /** The scripted failure status, or null after recording the request. */
  const take = (r: EngineRequest) => {
    const status = rec.takeFailure(r);
    if (status === null) rec.record(r);
    return status;
  };
  overrideEngine({
    ...base,
    generate: async (r) => {
      const status = take(r);
      if (status !== null) throw providerError(status);
      if (refuseNext) {
        refuseNext = false;
        throw new ModelRefusedError();
      }
      return base.generate(r);
    },
    stream(r) {
      const status = take(r);
      if (status === null && refuseNext) {
        // Like the real SDK: some text may arrive, then the finish reason says "refusal".
        refuseNext = false;
        const out = base.stream(r);
        const done = Promise.reject(new ModelRefusedError());
        done.catch(() => undefined); // handled: awaiting it still rejects
        return { ...out, done };
      }
      if (status === null) return base.stream(r);
      return {
        // oxlint-disable-next-line require-yield -- a stream that fails before its first delta
        deltas: (async function* (): AsyncGenerator<string> {
          throw providerError(status);
        })(),
        usage: Promise.resolve({ inputTokens: 0, outputTokens: 0 }),
        done: Promise.resolve(),
      };
    },
  });
  const stepCalls: StepCallOptions[] = [];
  const bedrockCalls: MantleSeen[] = [];
  return {
    ...rec.api,
    /** The next call is declined by the model (stop_reason "refusal"). */
    refuseNext: () => {
      refuseNext = true;
    },
    /**
     * Script ai.step: each model step answers with the next entry (text, tool calls, a refusal
     * or a provider failure); past the script the model answers "[test model] done". Every
     * step's call options are recorded after the engine's allow-list and redaction — exactly
     * what a provider would have read.
     */
    scriptSteps: (script: readonly ScriptedStep[]) => {
      let n = 0;
      stepCalls.length = 0; // a new script starts a new record of what the model saw
      overrideStepModel({
        specificationVersion: "v4",
        provider: "test",
        modelId: "test-steps",
        supportedUrls: {},
        doGenerate: () => Promise.reject(new Error("the fake step model only streams")),
        doStream: async (o) => {
          stepCalls.push(o);
          const s = script[n] ?? { text: "[test model] done" };
          n++;
          return { stream: fakeStepStream(scriptedParts(s, o, n)) };
        },
      });
    },
    /** The call options of every step so far (after redaction). */
    stepCalls: (): readonly StepCallOptions[] => stepCalls,
    /**
     * Script Amazon Bedrock: while set, every Bedrock call (one-shot, stream and ai.step) runs the
     * REAL Bedrock Mantle SDK over a Mantle-shaped fake (platform/service-kit/ai/bedrock-mantle-fake.ts) that
     * answers the next entry (past the script: the echo). Each request is recorded as Mantle would
     * have read it (Region, model id, bearer auth present, Chat Completions body), after redaction.
     */
    scriptBedrock: (script: readonly MantleScript[] = []) => {
      let n = 0;
      bedrockCalls.length = 0;
      overrideBedrockMantle((seen) => {
        bedrockCalls.push(seen);
        const s = script[n];
        n++;
        return s ?? { text: `[bedrock test model] done` };
      });
    },
    /** Every Mantle request so far (since the last `scriptBedrock`). */
    bedrockCalls: (): readonly MantleSeen[] => bedrockCalls,
    restore: () => {
      overrideEngine(null);
      overrideStepModel(null);
      overrideBedrockMantle(null);
      bedrockCalls.length = 0; // a new test starts with no recorded Bedrock calls
    },
  };
}
