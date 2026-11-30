/*
 * The fast-tier eval's real caller (ACA-2642): Amazon Bedrock in eu-north-1 through the same
 * SDKs and adapters the engine uses (services/platform/ai/engine.ts `bedrockModel`):
 *   mantle    `@ai-sdk/amazon-bedrock/mantle` createBedrockMantle(...).chat(id): Chat Completions
 *             on `bedrock-mantle.eu-north-1.api.aws` (GLM, gpt-oss, Qwen, MiniMax);
 *   converse  `@ai-sdk/amazon-bedrock` createAmazonBedrock(...)(id): Converse on
 *             `bedrock-runtime.eu-north-1.amazonaws.com` (Claude, Nova; `eu.` ids are EU profiles).
 * engine.ts itself is not imported: it needs the Encore runtime. The one difference is the
 * credential: the engine sends the platform's Bedrock API key; this eval signs with SigV4 from the
 * STANDARD AWS CREDENTIAL CHAIN of whoever runs it (an AWS profile, resolved by the AWS CLI into
 * this process's environment for the run), never an API key and never a file.
 *
 * It never reads, prints or writes a credential value: `credentialGate` only checks that the
 * variables are present, and the values go straight from the environment to the SDK's signer.
 * It refuses to run in CI, under a test runner, outside eu-north-1, or when a long-term Bedrock
 * API key (AWS_BEARER_TOKEN_BEDROCK) is in the environment (that would bypass the chain).
 */

import type { EvalCaller } from "./harness";
import type { EvalModel } from "./models";

/** Whether a live run may start; the reason when not. Never echoes a value. */
export type CredentialGate = { ok: true } | { ok: false; reason: string };

const truthy = (v: string | undefined) => !!v && v !== "0" && v.toLowerCase() !== "false";

/** The checks before any network call (pure; the command passes `process.env`). */
export function credentialGate(
  env: Readonly<Record<string, string | undefined>>,
  region: string,
): CredentialGate {
  if (region !== "eu-north-1")
    return { ok: false, reason: "the eval runs in eu-north-1 only (the Region in effect)" };
  if (
    truthy(env.CI) ||
    truthy(env.GITHUB_ACTIONS) ||
    truthy(env.BUILDKITE) ||
    truthy(env.GITLAB_CI)
  )
    return { ok: false, reason: "never in CI: Lukas or the CTO runs it by hand" };
  if (truthy(env.VITEST) || env.NODE_ENV === "test" || truthy(env.ENCORE_TEST))
    return { ok: false, reason: "never under a test runner" };
  if ((env.AWS_BEARER_TOKEN_BEDROCK ?? "").trim())
    return {
      ok: false,
      reason:
        "AWS_BEARER_TOKEN_BEDROCK is set: unset it; the eval signs with the AWS credential chain only, never an API key",
    };
  if (!(env.AWS_ACCESS_KEY_ID ?? "").trim() || !(env.AWS_SECRET_ACCESS_KEY ?? "").trim())
    return {
      ok: false,
      reason:
        "no AWS credentials in this process: run it through `aws configure export-credentials --profile <the Bedrock eval role's profile> --format env-no-export` (see REPORT.md, How to run)",
    };
  return { ok: true };
}

/** The real caller. Loads the SDKs on first use; one SDK model object per model id. */
export function bedrockCaller(
  env: Readonly<Record<string, string | undefined>>,
  region: string,
): EvalCaller {
  const credentialProvider = async () => ({
    accessKeyId: env.AWS_ACCESS_KEY_ID ?? "",
    secretAccessKey: env.AWS_SECRET_ACCESS_KEY ?? "",
    ...(env.AWS_SESSION_TOKEN ? { sessionToken: env.AWS_SESSION_TOKEN } : {}),
  });
  const cache = new Map<string, unknown>();
  async function modelFor(m: EvalModel): Promise<unknown> {
    const hit = cache.get(m.id);
    if (hit) return hit;
    const built =
      m.adapter === "mantle"
        ? (await import("@ai-sdk/amazon-bedrock/mantle"))
            .createBedrockMantle({ region, credentialProvider })
            .chat(m.id)
        : (await import("@ai-sdk/amazon-bedrock")).createAmazonBedrock({
            region,
            credentialProvider,
          })(m.id);
    cache.set(m.id, built);
    return built;
  }
  return async (r) => {
    const { generateText } = await import("ai");
    const model = (await modelFor(r.model)) as Parameters<typeof generateText>[0]["model"];
    // As the engine calls it (no temperature: the product sends none), with no SDK retries so a
    // throttle shows as an error and the latency is one call's.
    const res = await generateText({
      model,
      system: r.system,
      prompt: r.prompt,
      maxOutputTokens: r.maxOutputTokens,
      maxRetries: 0,
    });
    return {
      text: res.text,
      inputTokens: res.usage.inputTokens ?? 0,
      outputTokens: res.usage.outputTokens ?? 0,
    };
  };
}
