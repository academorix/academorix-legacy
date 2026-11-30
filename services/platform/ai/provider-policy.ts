/*
 * Which provider a call actually runs on: decided here, in one pure function, so it is tested
 * without a database, a flag service or a provider. Owner decision 2026-11-11: Academorix AI
 * launches on the Claude API (Anthropic). Amazon Bedrock (Mantle Chat Completions, Z.ai GLM-5) is
 * a second provider behind the operator-only flag `ai.provider.bedrock` (off): while off, Bedrock
 * is hidden and refused everywhere, whatever any other flag or academy says.
 *
 * ACA-2892 (CTO, 30 Nov 2026): Anthropic declined zero data retention, so a Claude API call runs
 * under Anthropic's standard API retention, while on Amazon Bedrock (eu-north-1) the model maker
 * does not receive inputs or outputs. So the platform default is Bedrock wherever Bedrock is
 * allowed, and a call that carries athlete data never runs on the Claude API just because Bedrock
 * is off: it is refused, unless the academy itself chose the Claude API in Settings → AI.
 *
 * The inputs, all read per call (no deploy to switch):
 *   bedrockAllowed   `ai.provider.bedrock` (global, off) AND the current AI notice names Bedrock
 *                    (`noticeNamesBedrock(AI_NOTICE_VERSION)`, below)
 *   platformDefault  `ai.provider.default`: "anthropic" | "bedrock" (global, "bedrock")
 *   byCapability     `ai.provider.byCapability`: a JSON object of product capability → provider,
 *                    e.g. {"assistant.web":"anthropic"} (global, empty = none)
 *   stored           the academy's Settings → AI choice: "default" (follow the platform),
 *                    "anthropic" or "bedrock"; null for platform calls (no academy)
 *   dataClass        whether the call carries athlete data (`dataClassOf`, below): "athlete",
 *                    "none", or absent = not known, read as "athlete" (fails closed)
 *
 * Order: Bedrock off → the Claude API for a call without athlete data, and for one with athlete
 * data only when the academy chose the Claude API itself; any other call is refused
 * (`athlete_data_refused`). Else an operator's per-capability override — except that an override
 * to Bedrock never replaces an academy's explicit choice of the Claude API (data never goes to a
 * provider or country the academy turned down). Else the academy's explicit choice. Else the
 * platform default. `capabilityExceptions` lists what an override moves, for the screen.
 */

export type AiProviderId = "bedrock" | "anthropic";

/**
 * The first Academorix AI notice version (`AI_NOTICE_VERSION`, "YYYY-MM-DD.N") whose words name
 * Amazon Bedrock in the EU (Sweden) as a sub-processor (docs/policies/ai-consent-texts.md A9,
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
 * The platform default while Ops has not set `ai.provider.default`: Amazon Bedrock in every
 * environment (ACA-2892, CTO 30 Nov 2026; before it production followed the Claude API, ACA-2132).
 * It only applies where Bedrock is allowed at all (`ai.provider.bedrock` on, a notice that names
 * it, the AI route gate): elsewhere `resolveProvider` never reads the default.
 */
export const PLATFORM_DEFAULT_PROVIDER: AiProviderId = "bedrock";

/**
 * The provider an environment follows while Ops has not set `ai.provider.default`: Bedrock in
 * every environment now (`PLATFORM_DEFAULT_PROVIDER`), so it no longer reads the Encore
 * environment's name (kept as a function: the Ops switch shows the environment's default).
 */
export const environmentDefaultProvider = (): AiProviderId => PLATFORM_DEFAULT_PROVIDER;

/**
 * `ai.provider.default`: a blank or unset value follows the environment's default
 * (`environmentDefaultProvider`, Bedrock); an exact "anthropic" or "bedrock" is Ops' choice;
 * anything else (a typo) follows the environment's default too, so a garbled value never moves
 * academies on the platform default to the Claude API.
 */
export const defaultProviderFrom = (
  value: string | null | undefined,
  environmentDefault: AiProviderId = PLATFORM_DEFAULT_PROVIDER,
): AiProviderId => {
  const v = (value ?? "").trim();
  if (v === "anthropic" || v === "bedrock") return v;
  return environmentDefault;
};

/**
 * Whether a call carries athlete data (ACA-2892): "athlete" (it may hold a child's or athlete's
 * name, records, numbers or picture) or "none" (it holds none by construction). A call whose class
 * is not known is read as "athlete": the rule fails closed.
 */
export type AiDataClass = "athlete" | "none";

/**
 * The capabilities that carry no athlete data by construction, by exact name (a parent never
 * covers a child capability): the academy's setup and public words, never a record about a person.
 *   onboarding.structure   the founder's description → branches, sports, age groups (run.ts)
 *   onboarding.guide       one setup step's field values from what the owner types (run.ts)
 *   website.section        the academy's own public website words (comms/marketing site-assistant.ts)
 *   website.translation    the same words, translated (site-assistant.ts)
 *   facilities.venue-draft a venue plan's layout, no personal data (academy/facilities venue-draft-ai.ts)
 * Every other capability, a new one, a missing one and any call with an image or a file is
 * "athlete". Add a name here only when its context builder provably reads no person's record.
 */
export const NO_ATHLETE_DATA_CAPABILITIES: readonly string[] = [
  "onboarding.structure",
  "onboarding.guide",
  "website.section",
  "website.translation",
  "facilities.venue-draft",
];

/**
 * A call's data class from what the engine knows of it: its capability (exact name, above) and
 * whether it carries an image or a file (`media`: a photo may show a child, so it is always
 * "athlete"). No capability (a settings read has none) is not known: "athlete".
 */
export function dataClassOf(
  capability: string | null | undefined,
  opts: { media?: boolean } = {},
): AiDataClass {
  if (opts.media) return "athlete";
  const c = (capability ?? "").trim();
  return c !== "" && NO_ATHLETE_DATA_CAPABILITIES.includes(c) ? "none" : "athlete";
}

/** The class says the call may carry athlete data (absent or unknown counts: fails closed). */
export const carriesAthleteData = (c: AiDataClass | null | undefined): boolean => c !== "none";

/** The stable code of a call refused by the athlete-data rule (error-codes-platform.ts). */
export const ATHLETE_DATA_REFUSED_CODE = "ai_athlete_data_needs_bedrock";

/**
 * What staff read when a call with athlete data is refused (`resolveProvider`): AI is not available
 * for this request right now. It names no provider's retention and promises nothing.
 */
export const ATHLETE_DATA_REFUSED =
  "AI isn't available right now for this request: it uses athlete information, which Academorix AI sends only to Amazon Bedrock unless your academy chooses the Claude API in Settings → AI.";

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
  /**
   * Whether the call carries athlete data (`dataClassOf`). Absent or null = not known, read as
   * "athlete" (fails closed). A read that only shows a provider and sends nothing passes "none".
   */
  dataClass?: AiDataClass | null;
}

export type ProviderSource = "bedrock_off" | "capability" | "academy" | "platform";

/**
 * The provider decision: a provider and the rule that picked it, or a refusal (the call carries
 * athlete data, Bedrock is off and the academy did not choose the Claude API: nothing is sent).
 */
export type ProviderDecision =
  | { provider: AiProviderId; source: ProviderSource }
  | { provider: null; source: "athlete_data_refused" };

/** The provider a call uses, and which rule decided it (for the settings screen and tests). */
export function resolveProvider(i: ProviderInputs): ProviderDecision {
  const chosen = providerOf(i.stored);
  if (!i.bedrockAllowed) {
    // ACA-2892: Bedrock off never moves athlete data to the Claude API on its own; only the
    // academy's own Claude API choice (Settings → AI) sends it there.
    if (carriesAthleteData(i.dataClass) && chosen !== "anthropic")
      return { provider: null, source: "athlete_data_refused" };
    return { provider: "anthropic", source: "bedrock_off" };
  }
  const override = i.capability ? i.byCapability?.[i.capability] : undefined;
  // An override may move a call to the Claude API, or to Bedrock unless the academy chose the
  // Claude API itself.
  if (override && !(override === "bedrock" && chosen === "anthropic"))
    return { provider: override, source: "capability" };
  if (chosen) return { provider: chosen, source: "academy" };
  return { provider: i.platformDefault, source: "platform" };
}

/**
 * The provider a read SHOWS (Settings → AI, the product's feature check, the provider check's one
 * fixed word): the decision for a call without athlete data, which always names a provider. It
 * sends nothing itself; every real call is decided again with its own data class (`resolveProvider`).
 */
export function providerShown(i: Omit<ProviderInputs, "dataClass">): AiProviderId {
  const d = resolveProvider({ ...i, dataClass: "none" });
  // A call without athlete data is never refused; the fallback only satisfies the type.
  return d.provider ?? PLATFORM_DEFAULT_PROVIDER;
}

/**
 * The capabilities an operator's override runs on another provider than the academy's own
 * (`providerShown` without a capability), sorted by name: Settings → AI lists them, so the
 * screen never says one provider while a feature runs on the other.
 */
export function capabilityExceptions(
  i: Omit<ProviderInputs, "capability" | "dataClass">,
): { capability: string; provider: AiProviderId }[] {
  const base = providerShown(i);
  return Object.keys(i.byCapability ?? {})
    .sort()
    .map((capability) => ({ capability, provider: providerShown({ ...i, capability }) }))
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
