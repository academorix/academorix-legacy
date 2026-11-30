import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";
import { readAppSecret } from "../../lib/secrets";
import { fakeProviders } from "../../lib/provider-mode";
import { BEDROCK_MODEL } from "./bedrock-policy";

/*
 * Provider configuration (owner decision 2026-11-12: exactly two providers). Application secrets,
 * names only; the values live in Infisical (project academorix-legacy, folder /services/backend)
 * and reach Encore through the owner's sync script, never a file, test, fixture, log or chat:
 *
 *   AnthropicApiKey   an Anthropic API key (console.anthropic.com › API keys): the Claude API
 *                     through the plain Vercel AI SDK (`@ai-sdk/anthropic`), no AI Gateway
 *   BedrockApiKey     an Amazon Bedrock long-term API key (Bedrock console in eu-north-1 ›
 *                     API keys), sent as the bearer token: Z.ai GLM-5 through the Chat
 *                     Completions API on the `bedrock-mantle` endpoint
 *                     (`@ai-sdk/amazon-bedrock/mantle`), in eu-north-1 only (bedrock-policy.ts)
 *
 * An empty or unset secret means that provider is "not configured": calls answer
 * failed_precondition with the secret's name, and Settings → AI shows which one to set. Tests
 * need neither (the fakes answer).
 */

export const AI_PROVIDERS = ["bedrock", "anthropic"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];
/**
 * The provider PLATFORM calls run on (no academy: the operator's assist and the public help chat,
 * platform-generate.ts): the Claude API (owner decision 2026-11-11). Not the academies' platform
 * default, which is Amazon Bedrock since ACA-2892 (`ai.provider.default`, provider-policy.ts
 * `PLATFORM_DEFAULT_PROVIDER`).
 */
export const DEFAULT_PROVIDER: AiProvider = "anthropic";

/** The secret each provider needs, by name (what the "not configured" state tells the admin). */
export const PROVIDER_SECRET: Record<AiProvider, string> = {
  bedrock: "BedrockApiKey",
  anthropic: "AnthropicApiKey",
};

/** Drafting model per provider (docs/AI.md §2.7). Bedrock: GLM-5, the only model it may run. */
export const MODEL_ID: Record<AiProvider, string> = {
  bedrock: BEDROCK_MODEL,
  anthropic: "claude-sonnet-5-5",
};

const bedrockApiKey = secret("BedrockApiKey");
const anthropicApiKey = secret("AnthropicApiKey");

export function providerKey(p: AiProvider): string | undefined {
  return p === "bedrock" ? readAppSecret(bedrockApiKey) : readAppSecret(anthropicApiKey);
}

/** `encore test`: the deterministic fake engine answers; no provider is ever called. */
export const isTestEnv = () => appMeta().environment.type === "test";

/**
 * Whether the deterministic fake engine answers here: `encore test`, and a preview environment
 * (row 14.25, services/lib/provider-mode.ts). Never staging or production.
 */
export const usesFakeEngine = () => isTestEnv() || fakeProviders();

/** Whether a provider can be called here (where the fake answers, always). */
export const providerConfigured = (p: AiProvider) => usesFakeEngine() || !!providerKey(p);
