import { APIError } from "encore.dev/api";

import { instrumentProvider } from "../../lib/fakes";
import { fakeEngine, overrideEngine, restoreEngine, type TextEngine } from "./engine";

/*
 * Laravel-style AI fake for `encore test`: every engine call (`generate`, `stream`) is recorded
 * as `{ method, args: [EngineRequest] }`, so a test asserts exactly what would have reached the
 * provider; the answer is the deterministic echo engine unless scripted
 * (`respondWith("generate", async () => ({ text, usage }))`). Failures throw what an unconfigured
 * or failing provider throws.
 *
 *   const ai = fakeAi();
 *   ai.failNext("rate_limited");
 *   ai.assertSent({ method: "generate", arg: { prompt: "…" } });
 */
export function fakeAi() {
  const fake = instrumentProvider<TextEngine>("ai", fakeEngine(), {
    sync: ["stream"],
    error: (reason) => APIError.unavailable(`ai provider: ${reason}`),
  });
  overrideEngine(fake.provider);
  return { ...fake, restore: restoreEngine };
}
