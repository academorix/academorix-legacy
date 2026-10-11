import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";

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
 * Bedrock region. Customer data lives in me-central-1; whether the Claude models are served
 * in-region there is the owner's residency decision (docs/AI.md §2.8) — change this constant
 * (and the model id to the region's inference profile) once it is confirmed.
 */
export const BEDROCK_REGION = "me-central-1";

/** Drafting model per provider (docs/AI.md §2.7: Sonnet for drafting). */
export const MODEL_ID: Record<AiProvider, string> = {
  bedrock: "anthropic.claude-sonnet-5-5",
  anthropic: "claude-sonnet-5-5",
};

const bedrockApiKey = secret("BedrockApiKey");
const anthropicApiKey = secret("AnthropicApiKey");

function read(s: () => string): string | undefined {
  try {
    const v = s();
    return v ? v : undefined;
  } catch {
    return undefined;
  }
}

export function providerKey(p: AiProvider): string | undefined {
  return p === "bedrock" ? read(bedrockApiKey) : read(anthropicApiKey);
}

/** `encore test`: the deterministic fake engine answers; no provider is ever called. */
export const isTestEnv = () => appMeta().environment.type === "test";

/** Whether a provider can be called here (the test environment always can — the fake). */
export const providerConfigured = (p: AiProvider) => isTestEnv() || !!providerKey(p);
