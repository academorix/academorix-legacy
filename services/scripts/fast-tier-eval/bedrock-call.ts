/*
 * The fast-tier eval's real caller (ACA-2642): Amazon Bedrock in eu-north-1 through the same
 * SDKs and adapters the engine uses (services/platform/ai/src/modules/ai/functions/engine.function.ts `bedrockModel`):
 *   mantle    `@ai-sdk/amazon-bedrock/mantle` createBedrockMantle(...).chat(id): Chat Completions
 *             on `bedrock-mantle.eu-north-1.api.aws` (GLM, gpt-oss, Qwen, MiniMax);
 *   converse  `@ai-sdk/amazon-bedrock` createAmazonBedrock(...)(id): Converse on
 *             `bedrock-runtime.eu-north-1.amazonaws.com` (Claude, Nova; `eu.` ids are EU profiles).
 * engine.ts itself is not imported: it needs the Encore runtime. The one difference is the
 * credential: the engine sends the platform's Bedrock API key; this eval is to sign with SigV4 from
 * the AWS profile named by AWS_PROFILE, resolved inside this process by an AWS credential chain
 * (CTO 30 Nov). Credentials are never exported into a shell (no `aws configure
 * export-credentials`), never an API key, never a file.
 *
 * OPEN DECISION (`LIVE_RUN_BLOCKER`): `@ai-sdk/amazon-bedrock` signs with aws4fetch and reads only
 * AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY or a `credentialProvider`; it has no profile chain, and
 * the services workspace has no AWS SDK v3 package that carries one. The freeze forbids adding
 * `@aws-sdk/credential-provider-node` (Lukas 30 Nov), so the live run refuses to start until the
 * CTO picks the credential path. The dry run, the gate and the scorer are unaffected.
 *
 * It never reads, prints or writes a credential value: `credentialGate` only checks which
 * variables are present. It refuses to run in CI, under a test runner, outside eu-north-1, without AWS_PROFILE, or when a
 * long-term Bedrock API key (AWS_BEARER_TOKEN_BEDROCK) or exported keys (AWS_ACCESS_KEY_ID,
 * AWS_SECRET_ACCESS_KEY, AWS_SESSION_TOKEN) are in the environment.
 */

import type { EvalCaller } from "./harness";
import type { EvalModel } from "./models";

/** Whether a live run may start; the reason when not. Never echoes a value. */
export type CredentialGate = { ok: true } | { ok: false; reason: string };

/** The AWS profile of the Bedrock eval role that the live run names (REPORT.md "How to run"). */
export const EVAL_PROFILE = "academorix-bedrock-eval";

/**
 * Exported AWS keys the run refuses: credentials come from the profile, resolved in process,
 * never from variables a shell exported (CTO 30 Nov: secrets are never decrypted into a session).
 */
export const EXPORTED_KEY_VARIABLES = [
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_SESSION_TOKEN",
] as const;

/**
 * Why the live run cannot start yet, or `null` once it can. Today: no in-process credential chain
 * resolves AWS_PROFILE (see the file header). Set to `null` in the change that wires the chain the
 * CTO picks into `bedrockCaller`.
 */
export const LIVE_RUN_BLOCKER: string | null =
  "the live run is blocked: no AWS credential chain in this process resolves AWS_PROFILE (@ai-sdk/amazon-bedrock has none, and the freeze forbids adding @aws-sdk/credential-provider-node); waiting on the CTO's pick of the credential path (see REPORT.md, How to run)";

/** Thrown by the live caller's credential provider while no chain is wired (a backstop: the command stops on `LIVE_RUN_BLOCKER` first). */
export class NoProfileChainError extends Error {
  override name = "NoProfileChainError";
}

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
  const exported = EXPORTED_KEY_VARIABLES.filter((name) => (env[name] ?? "").trim());
  if (exported.length > 0)
    return {
      ok: false,
      reason: `${exported.join(", ")} ${exported.length === 1 ? "is" : "are"} set: unset ${exported.length === 1 ? "it" : "them"}; credentials are never exported into a shell; run it with AWS_PROFILE=${EVAL_PROFILE}, resolved in process (see REPORT.md, How to run)`,
    };
  if (!(env.AWS_PROFILE ?? "").trim())
    return {
      ok: false,
      reason: `AWS_PROFILE is not set: run it with AWS_PROFILE=${EVAL_PROFILE}, resolved in this process (see REPORT.md, How to run)`,
    };
  return { ok: true };
}

/**
 * The real caller. Loads the SDKs on first use; one SDK model object per model id. Credentials
 * must come from the profile named by AWS_PROFILE, resolved in this process; `credentialGate` has
 * already refused exported keys and API keys, so the SDK's own environment fallback never applies.
 * Until the CTO picks the credential path, the provider throws `NoProfileChainError` before any
 * request is signed (no network call).
 */
export function bedrockCaller(
  _env: Readonly<Record<string, string | undefined>>,
  region: string,
): EvalCaller {
  const credentialProvider = async (): Promise<{
    accessKeyId: string;
    secretAccessKey: string;
    sessionToken?: string;
  }> => {
    throw new NoProfileChainError(LIVE_RUN_BLOCKER ?? "no credential chain wired");
  };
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
