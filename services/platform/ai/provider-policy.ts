import type { AiProvider } from "./config";

/*
 * Which provider an academy's AI actually runs on (DPIA C12, residency). Until the owner approves
 * the Anthropic API as a sub-processor with a stated location, the platform flag
 * `ai.provider.anthropic` is off: the choice is hidden, saving it is refused, and an academy
 * already set to it runs on Amazon Bedrock (EU geo profile) without a data migration. Pure, so it
 * is tested without a database or a provider.
 */

/** The provider a call uses: the stored choice, unless it is Anthropic and that is not allowed. */
export function effectiveProvider(
  stored: string | null | undefined,
  anthropicAllowed: boolean,
): AiProvider {
  return stored === "anthropic" && anthropicAllowed ? "anthropic" : "bedrock";
}

/** The providers an academy may choose from right now. */
export function selectableProviders(
  all: readonly AiProvider[],
  anthropicAllowed: boolean,
): AiProvider[] {
  return all.filter((p) => p !== "anthropic" || anthropicAllowed);
}
