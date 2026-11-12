/*
 * Which provider a call actually runs on: decided here, in one pure function, so it is tested
 * without a database, a flag service or a provider. Owner decision 2026-11-11: Academorix AI
 * launches on the Claude API (Anthropic). Amazon Bedrock (Converse API, Z.ai GLM-5 by default) is
 * a second provider behind the operator-only flag `ai.provider.bedrock` (off): while off, Bedrock
 * is hidden and refused everywhere, whatever any other flag or academy says.
 *
 * The inputs, all read per call (no deploy to switch):
 *   bedrockAllowed   `ai.provider.bedrock` (global, off)
 *   platformDefault  `ai.provider.default`: "anthropic" | "bedrock" (global, "anthropic")
 *   byCapability     `ai.provider.byCapability`: a JSON object of product capability → provider,
 *                    e.g. {"assistant.web":"anthropic"} (global, empty = none)
 *   stored           the academy's Settings → AI choice: "default" (follow the platform),
 *                    "anthropic" or "bedrock"; null for platform calls (no academy)
 *
 * Order: Bedrock off → the Claude API. Else an operator's per-capability override. Else the
 * academy's explicit choice. Else the platform default.
 */

export type AiProviderId = "bedrock" | "anthropic";

/** What an academy may store: an explicit provider, or "default" (follow the platform). */
export const PROVIDER_CHOICES = ["default", "anthropic", "bedrock"] as const;
export type ProviderChoice = (typeof PROVIDER_CHOICES)[number];

export const providerOf = (v: unknown): AiProviderId | null =>
  v === "anthropic" || v === "bedrock" ? v : null;

/** The academy's stored value as a choice (a missing or unknown value follows the platform). */
export const choiceOf = (stored: string | null | undefined): ProviderChoice =>
  providerOf(stored) ?? "default";

/** `ai.provider.default`: "bedrock" only when it says so exactly; anything else is the Claude API. */
export const defaultProviderFrom = (value: string | null | undefined): AiProviderId =>
  (value ?? "").trim() === "bedrock" ? "bedrock" : "anthropic";

const CAPABILITY = /^[a-z][a-z0-9.-]{1,59}$/;
const MAX_OVERRIDES = 50;
const MAX_TEXT = 4_000;

/**
 * `ai.provider.byCapability`: a JSON object of product capability → provider. Anything that is
 * not that (bad JSON, an array, an unknown provider, a malformed capability) is ignored entry by
 * entry, so a typo never turns a capability on or off — it just falls back to the next rule.
 */
export function byCapabilityFrom(value: string | null | undefined): Record<string, AiProviderId> {
  const text = (value ?? "").trim();
  if (!text || text.length > MAX_TEXT) return {};
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return {};
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, AiProviderId> = {};
  for (const [k, v] of Object.entries(raw).slice(0, MAX_OVERRIDES)) {
    const p = providerOf(v);
    if (p && CAPABILITY.test(k)) out[k] = p;
  }
  return out;
}

export interface ProviderInputs {
  stored: string | null | undefined;
  bedrockAllowed: boolean;
  platformDefault: AiProviderId;
  byCapability?: Readonly<Record<string, AiProviderId>>;
  /** The product capability asking ("assistant.chat"); absent for a settings read. */
  capability?: string | null;
}

export type ProviderSource = "bedrock_off" | "capability" | "academy" | "platform";

/** The provider a call uses, and which rule decided it (for the settings screen and tests). */
export function resolveProvider(i: ProviderInputs): {
  provider: AiProviderId;
  source: ProviderSource;
} {
  if (!i.bedrockAllowed) return { provider: "anthropic", source: "bedrock_off" };
  const override = i.capability ? i.byCapability?.[i.capability] : undefined;
  if (override) return { provider: override, source: "capability" };
  const chosen = providerOf(i.stored);
  if (chosen) return { provider: chosen, source: "academy" };
  return { provider: i.platformDefault, source: "platform" };
}

/** The choices an academy may save right now ("default" and the Claude API always). */
export function selectableChoices(bedrockAllowed: boolean): ProviderChoice[] {
  return PROVIDER_CHOICES.filter((c) => c !== "bedrock" || bedrockAllowed);
}

/** The providers listed in Settings → AI right now. */
export function selectableProviders<P extends string>(
  all: readonly P[],
  bedrockAllowed: boolean,
): P[] {
  return all.filter((p) => p !== "bedrock" || bedrockAllowed);
}
