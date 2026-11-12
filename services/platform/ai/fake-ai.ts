import { fakeRecorder } from "@academorix/backend-kit/fake-recorder";

import { ModelRefusedError, fakeEngine, overrideEngine, type EngineRequest } from "./engine";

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
  return {
    ...rec.api,
    /** The next call is declined by the model (stop_reason "refusal"). */
    refuseNext: () => {
      refuseNext = true;
    },
    restore: () => overrideEngine(null),
  };
}
