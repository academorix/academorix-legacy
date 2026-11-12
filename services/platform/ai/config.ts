import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";
import { readAppSecret } from "../../lib/secrets";
import { fakeProviders } from "../../lib/provider-mode";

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
export const DEFAULT_PROVIDER: AiProvider = "anthropic";

/** The secret each provider needs, by name (what the "not configured" state tells the admin). */
export const PROVIDER_SECRET: Record<AiProvider, string> = {
  bedrock: "BedrockApiKey",
  anthropic: "AnthropicApiKey",
};

/**
 * Bedrock: Claude in Amazon Bedrock — the Anthropic Messages API on the `bedrock-runtime`
 * endpoint (`/anthropic/v1/messages`, Bedrock API key in `x-api-key`). Claude Sonnet 5.5 is NOT
 * served on `bedrock-mantle` in any EU Region (only us-gov-west-1) — that path answered 404
 * "model does not exist" — and has no in-Region option on `bedrock-runtime` in eu-west-1, only the
 * EU geo profile `eu.anthropic.…`, which keeps requests inside EU Regions (Frankfurt, Stockholm,
 * Milan, Spain, Ireland, Paris). Source: the Claude Sonnet 5.5 model card,
 * https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-sonnet-5-5.html
 */
export const BEDROCK_REGION = "eu-west-1";
export const BEDROCK_BASE_URL = `https://bedrock-runtime.${BEDROCK_REGION}.amazonaws.com/anthropic/v1`;

/** Drafting model per provider (docs/AI.md §2.7: Sonnet for drafting). */
export const MODEL_ID: Record<AiProvider, string> = {
  bedrock: "eu.anthropic.claude-sonnet-5-5",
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
