/*
 * Which provider a call actually runs on: decided here, in one pure function, so it is tested
 * without a database, a flag service or a provider. Owner decision 2026-11-11: Academorix AI
 * launches on the Claude API (Anthropic). Amazon Bedrock (Mantle Chat Completions, Z.ai GLM-5) is
 * a second provider behind the operator-only flag `ai.provider.bedrock` (off): while off, Bedrock
 * is hidden and refused everywhere, whatever any other flag or academy says.
 *
 * The inputs, all read per call (no deploy to switch):
 *   bedrockAllowed   `ai.provider.bedrock` (global, off) AND the current AI notice names Bedrock
 *                    (`noticeNamesBedrock(AI_NOTICE_VERSION)`, below)
 *   platformDefault  `ai.provider.default`: "anthropic" | "bedrock" (global, "anthropic")
 *   byCapability     `ai.provider.byCapability`: a JSON object of product capability → provider,
 *                    e.g. {"assistant.web":"anthropic"} (global, empty = none)
 *   stored           the academy's Settings → AI choice: "default" (follow the platform),
 *                    "anthropic" or "bedrock"; null for platform calls (no academy)
 *
 * Order: Bedrock off → the Claude API. Else an operator's per-capability override — except that
 * an override to Bedrock never replaces an academy's explicit choice of the Claude API (data never
 * goes to a provider or country the academy turned down). Else the academy's explicit choice.
 * Else the platform default. `capabilityExceptions` lists what an override moves, for the screen.
 */

export type AiProviderId = "bedrock" | "anthropic";

/**
 * The first Academorix AI notice version (`AI_NOTICE_VERSION`, "YYYY-MM-DD.N") whose words name
 * Amazon Bedrock in the EU (Sweden) as a sub-processor (apps/academorix/help/src/internal/policies/ai-consent-texts.md A9,
 * DPIA addendum section 5). Before it the notice and the guardians' consent say "Anthropic, in the
 * United States" only, so Bedrock stays off whatever the operator flag says: nothing is sent to
 * a processor or a country the academy and the guardians were never told about. An academy that
 * accepted an older notice reads as AI off until it accepts the current one (addendum D3).
 */
export const BEDROCK_NOTICE_FROM = "2026-11-13.1";

const NOTICE_VERSION = /^(\d{4}-\d{2}-\d{2})\.(\d{1,4})$/;

/** `version` is `min` or a later notice version; anything malformed is not (fails closed). */
export function noticeVersionAtLeast(version: string | null | undefined, min: string): boolean {
  const v = NOTICE_VERSION.exec((version ?? "").trim());
  const m = NOTICE_VERSION.exec(min);
  if (!v || !m) return false;
  if (v[1] !== m[1]) return v[1]! > m[1]!;
  return Number(v[2]) >= Number(m[2]);
}

/** The notice version names Amazon Bedrock, so Bedrock may be used at all. */
export const noticeNamesBedrock = (version: string | null | undefined): boolean =>
  noticeVersionAtLeast(version, BEDROCK_NOTICE_FROM);

/** What an academy may store: an explicit provider, or "default" (follow the platform). */
export const PROVIDER_CHOICES = ["default", "anthropic", "bedrock"] as const;
export type ProviderChoice = (typeof PROVIDER_CHOICES)[number];

export const providerOf = (v: unknown): AiProviderId | null =>
  v === "anthropic" || v === "bedrock" ? v : null;

/** The academy's stored value as a choice (a missing or unknown value follows the platform). */
export const choiceOf = (stored: string | null | undefined): ProviderChoice =>
  providerOf(stored) ?? "default";

/**
 * The provider an environment follows while Ops has not set `ai.provider.default` (owner swap,
 * ACA-2132): production runs the Claude API with Bedrock second; staging, dev and previews run
 * Bedrock (GLM-5) with the Claude API second. Keyed by the ENCORE ENVIRONMENT NAME, so the GCP
 * and AWS environments each follow their kind with no manual flag; local and `encore test` (and
 * any name that is not clearly a non-production cloud) keep the Claude API. Production is matched
 * first, so a name containing "prod" can never default to Bedrock.
 */
export function environmentDefaultProvider(encoreEnvName: string | null | undefined): AiProviderId {
  const env = (encoreEnvName ?? "").trim().toLowerCase();
  if (!env || env.includes("prod")) return "anthropic";
  if (env === "staging" || env.startsWith("staging-") || env === "dev" || /^pr\d+$/.test(env))
    return "bedrock";
  return "anthropic";
}

/**
 * `ai.provider.default`: a blank or unset value follows the environment's default
 * (`environmentDefaultProvider`); an exact "anthropic" or "bedrock" is Ops' choice; anything else
 * (a typo) is the Claude API, so a garbled value never opens Bedrock.
 */
export const defaultProviderFrom = (
  value: string | null | undefined,
  environmentDefault: AiProviderId = "anthropic",
): AiProviderId => {
  const v = (value ?? "").trim();
  if (v === "") return environmentDefault;
  return v === "bedrock" ? "bedrock" : "anthropic";
};

/** A product capability name in `ai.provider.byCapability` ("assistant.web"). */
export const CAPABILITY_KEY = /^[a-z][a-z0-9.-]{1,59}$/;
/** At most this many per-capability overrides are read (and saved by the Ops switch). */
export const MAX_CAPABILITY_OVERRIDES = 50;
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
  for (const [k, v] of Object.entries(raw).slice(0, MAX_CAPABILITY_OVERRIDES)) {
    const p = providerOf(v);
    if (p && CAPABILITY_KEY.test(k)) out[k] = p;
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
  const chosen = providerOf(i.stored);
  // An override may move a call to the Claude API, or to Bedrock unless the academy chose the
  // Claude API itself.
  if (override && !(override === "bedrock" && chosen === "anthropic"))
    return { provider: override, source: "capability" };
  if (chosen) return { provider: chosen, source: "academy" };
  return { provider: i.platformDefault, source: "platform" };
}

/**
 * The capabilities an operator's override runs on another provider than the academy's own
 * (`resolveProvider` without a capability), sorted by name: Settings → AI lists them, so the
 * screen never says one provider while a feature runs on the other.
 */
export function capabilityExceptions(
  i: Omit<ProviderInputs, "capability">,
): { capability: string; provider: AiProviderId }[] {
  const base = resolveProvider(i).provider;
  return Object.keys(i.byCapability ?? {})
    .sort()
    .map((capability) => ({ capability, provider: resolveProvider({ ...i, capability }).provider }))
    .filter((e) => e.provider !== base);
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
