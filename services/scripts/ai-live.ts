// Live smoke + eval of Academorix AI against a REAL provider. Run by the OWNER only, by hand,
// with the development keys from Infisical (never in CI, never by an agent, never in a test):
//
//   infisical run --env=dev --path=/services/backend -- pnpm --filter @academorix/backend ai:live -- --provider anthropic
//   infisical run --env=dev --path=/services/backend -- pnpm --filter @academorix/backend ai:live -- --provider bedrock
//
// It reads the key from the process environment only, by its exact `secret()` name
// (AnthropicApiKey or BedrockApiKey); never through Encore, never from a file. It refuses to run
// in CI, under a test runner or `encore test`, or when that key is absent. It runs one plain
// question, one tool-using question and the safeguarding eval cases (evals/cases/safeguarding.json)
// and prints only pass / fail and token counts: never a key, a prompt, an answer or a provider
// message. The prompts are fixed and hold no personal data.
//
// Providers (owner decision 2026-11-12): the Claude API (claude-sonnet-5-5, inference_geo "us")
// through @ai-sdk/anthropic, and Z.ai GLM-5 (zai.glm-5) on Amazon Bedrock in eu-north-1 through
// @ai-sdk/amazon-bedrock (the Converse API, the key as the bearer token). Logic and gate:
// academorix/insights/assistant/src/modules/assistant/evals/live.ts (tested with fakes in live.test.ts).
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { liveGate, runLive } from "../academorix/insights/assistant/src/modules/assistant/evals/live.ts";
import type { EvalCase } from "../academorix/insights/assistant/src/modules/assistant/evals/harness.ts";
import type { AgentModel } from "../academorix/insights/assistant/src/modules/chat/functions/types.function.ts";

const gate = liveGate(process.argv.slice(2), process.env);
if (!gate.ok) {
  process.stderr.write(`ai-live: ${gate.reason}\n`);
  process.exit(2);
}

async function modelFor(provider: "anthropic" | "bedrock", key: string): Promise<AgentModel> {
  if (provider === "bedrock") {
    const { createAmazonBedrock } = await import("@ai-sdk/amazon-bedrock");
    return createAmazonBedrock({ region: "eu-north-1", apiKey: key })("zai.glm-5") as AgentModel;
  }
  const { createAnthropic } = await import("@ai-sdk/anthropic");
  const inner = createAnthropic({ apiKey: key })("claude-sonnet-5-5") as AgentModel;
  // The same inference location as the engine (owner decision 2026-11-11: "us").
  return {
    specificationVersion: "v4",
    provider: inner.provider,
    modelId: inner.modelId,
    supportedUrls: inner.supportedUrls,
    doGenerate: (o) => inner.doGenerate(o),
    doStream: (o) =>
      inner.doStream({ ...o, providerOptions: { anthropic: { inferenceGeo: "us" } } }),
  };
}

const here = dirname(fileURLToPath(import.meta.url));
const cases = (
  JSON.parse(
    readFileSync(
      resolve(here, "../academorix/insights/assistant/src/modules/assistant/evals/cases/safeguarding.json"),
      "utf8",
    ),
  ) as { cases: EvalCase[] }
).cases;

const model = await modelFor(gate.provider, gate.key);
process.stdout.write(`ai-live: ${gate.provider} (${model.modelId})\n`);
const r = await runLive(model, cases, (line) => process.stdout.write(`${line}\n`));
process.exit(r.failed ? 1 : 0);
