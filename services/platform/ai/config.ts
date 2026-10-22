import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";
import { readAppSecret } from "../../lib/secrets";

/*
 * Provider configuration. Application secrets — names only; a human sets each value per
 * environment (`encore secret set --type <local|dev|prod> <Name>`), never in a file, test,
 * fixture, log or chat:
 *
 *   BedrockApiKey     an Amazon Bedrock API key (Bedrock console › API keys) for BEDROCK_REGION
 *   AnthropicApiKey   an Anthropic API key (console.anthropic.com › API keys)
 *
 * Non-secret values (region, model ids) are code. An unset secret means that provider is
 * "not configured": calls answer failed_precondition with the secret's name, and the
 * console's AI settings show which one to set. Tests need neither (the fake engine runs).
 */

export const AI_PROVIDERS = ["bedrock", "anthropic"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];
export const DEFAULT_PROVIDER: AiProvider = "bedrock";

/** The secret each provider needs, by name (what the "not configured" state tells the admin). */
export const PROVIDER_SECRET: Record<AiProvider, string> = {
  bedrock: "BedrockApiKey",
  anthropic: "AnthropicApiKey",
};

/**
 * Bedrock: Claude in Amazon Bedrock — the Messages API at `bedrock-mantle.<region>.api.aws`
 * (REMAINING-TASKS.md 20.23). Current Claude models (Sonnet 5.5) are NOT served by the legacy
 * Converse API and have no geo inference-profile id (`eu.anthropic.…`): every call on that path
 * failed. eu-west-1 (Ireland, where the backend runs — 18.9 §9, decision 13) is an "in-region
 * only" endpoint there, so requests stay in Ireland. The Bedrock API key goes in `x-api-key`.
 */
export const BEDROCK_REGION = "eu-west-1";
export const BEDROCK_BASE_URL = `https://bedrock-mantle.${BEDROCK_REGION}.api.aws/anthropic/v1`;

/** Drafting model per provider (docs/AI.md §2.7: Sonnet for drafting). */
export const MODEL_ID: Record<AiProvider, string> = {
  bedrock: "anthropic.claude-sonnet-5-5",
  anthropic: "claude-sonnet-5-5",
};

const bedrockApiKey = secret("BedrockApiKey");
const anthropicApiKey = secret("AnthropicApiKey");

export function providerKey(p: AiProvider): string | undefined {
  return p === "bedrock" ? readAppSecret(bedrockApiKey) : readAppSecret(anthropicApiKey);
}

/** `encore test`: the deterministic fake engine answers; no provider is ever called. */
export const isTestEnv = () => appMeta().environment.type === "test";

/** Whether a provider can be called here (the test environment always can — the fake). */
export const providerConfigured = (p: AiProvider) => isTestEnv() || !!providerKey(p);
