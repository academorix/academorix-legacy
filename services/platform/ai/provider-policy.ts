import type { AiProvider } from "./config";

/*
 * Which provider an academy's AI actually runs on. Owner decision 2026-11-11: Academorix AI
 * launches on the Claude API (Anthropic). Amazon Bedrock is behind the operator-only flag
 * `ai.provider.bedrock` (off): while off, the choice is hidden, saving it is refused, and an
 * academy stored as "bedrock" runs on the Claude API without its row being rewritten. Pure, so it
 * is tested without a database or a provider.
 */

/** The provider a call uses: the stored choice, unless it is Bedrock and that is not allowed. */
export function effectiveProvider(
  stored: string | null | undefined,
  bedrockAllowed: boolean,
): AiProvider {
  return stored === "bedrock" && bedrockAllowed ? "bedrock" : "anthropic";
}

/** The providers an academy may choose from right now. */
export function selectableProviders(
  all: readonly AiProvider[],
  bedrockAllowed: boolean,
): AiProvider[] {
  return all.filter((p) => p !== "bedrock" || bedrockAllowed);
}

/**
 * An operator flag that lets AI do something (`ai.engine`, `ai.provider.bedrock`) counts as on
 * only when it says on AND was read from the flag store. When the store can't be read the config
 * service serves the catalogue default (`ai.engine` is on in development, off in staging and
 * production), which must never switch AI back on after an operator turned it off: the kill
 * switch fails closed (review F2).
 */
export function flagOnFromStore(f: { on: boolean; source?: string }): boolean {
  return f.on && f.source === "store";
}
