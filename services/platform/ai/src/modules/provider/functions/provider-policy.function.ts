/*
 * Which provider a call actually runs on: decided here, in one pure function, so it is tested
 * without a database, a flag service or a provider. Owner decision 2026-11-11: Academorix AI
 * launches on the Claude API (Anthropic). Amazon Bedrock (Mantle Chat Completions, Z.ai GLM-5) is
 * a second provider behind the operator-only flag `ai.provider.bedrock`: while off, Bedrock is
 * hidden and refused everywhere, whatever any other flag or academy says. Owner ruling, 30 Nov 2026
 * (ACA-2892): the flag is always on in staging and production (catalogue default), no academy or
 * user can override it, and an operator's global off is the incident kill switch, which fails
 * closed (athlete data refused, below).
 *
 * ACA-2892 (CTO, 30 Nov 2026): Anthropic declined zero data retention, so a Claude API call runs
 * under Anthropic's standard API retention, while on Amazon Bedrock (eu-north-1) the model maker
 * does not receive inputs or outputs. So the platform default is Bedrock wherever Bedrock is
 * allowed, and a call that carries athlete data never runs on the Claude API just because Bedrock
 * is off: it is refused, unless the academy itself chose the Claude API in Settings → AI (and,
 * since the ACA-2554 gate below, only while `ai.provider.anthropicAthleteData` is on).
 *
 * The inputs, all read per call (no deploy to switch):
 *   bedrockAllowed   `ai.provider.bedrock` (global, off) AND the current AI notice names Bedrock
 *                    (`noticeNamesBedrock(AI_NOTICE_VERSION)`, below)
 *   platformDefault  `ai.provider.default`: "anthropic" | "bedrock" (global, "anthropic" since
 *                    ACA-2554)
 *   anthropicAthleteData  `ai.provider.anthropicAthleteData` (global, store only, off in
 *                    production): the master gate for athlete data on the Claude API (ACA-2554)
 *   byCapability     `ai.provider.byCapability`: a JSON object of product capability → provider,
 *                    e.g. {"assistant.web":"anthropic"} (global, empty = none)
 *   stored           the academy's Settings → AI choice: "default" (follow the platform),
 *                    "anthropic" or "bedrock"; null for platform calls (no academy)
 *   dataClass        whether the call carries athlete data (`dataClassOf`, below): "athlete",
 *                    "none", or absent = not known, read as "athlete" (fails closed)
 *
 * Order: Bedrock off → the Claude API for a call without athlete data, and for one with athlete
 * data only while the gate is on and the academy chose the Claude API itself; any other call is
 * refused
 * (`athlete_data_refused`). Else an operator's per-capability override — except that an override
 * to Bedrock never replaces an academy's explicit choice of the Claude API (data never goes to a
 * provider or country the academy turned down). Else the academy's explicit choice. Else the
 * platform default. `capabilityExceptions` lists what an override moves, for the screen.
 *
 * ACA-2892 fix round (CTO, 30 Nov 2026): with Bedrock allowed, an OPERATOR's route (the Ops
 * platform default `ai.provider.default` = "anthropic", or an `ai.provider.byCapability` override
 * to "anthropic") never sends a call with athlete data to the Claude API either: only the
 * academy's own Settings → AI choice of the Claude API does. Such a call runs on Bedrock instead
 * (`athlete_data_bedrock`; Bedrock is allowed here, so it is preferred over a refusal), and a call
 * that cannot run on Bedrock (a feature only the Claude API has, such as web search) is refused
 * with `ai_athlete_data_needs_bedrock` by the engine (api.ts `pickProvider`). Calls without athlete
 * data still follow the operator's route.
 *
 * ACA-2554 (owner decision, 2 Dec 2026, FIG-88): Claude models are not available to us on Bedrock,
 * so production AI runs on the Claude API (United States, which the AI notice and the family
 * consent already name): the platform default is "anthropic" (`PLATFORM_DEFAULT_PROVIDER`) and
 * Bedrock is a mapped fallback route (fallback.ts; the tier map applies to both providers,
 * routing.ts).
 *
 * ACA-2554 gate (CTO ruling, 2 Dec 2026, FIG-88): the operator gate
 * `ai.provider.anthropicAthleteData` (`anthropicAthleteData`, read from the store only) is the
 * master over the academy's provider choice for athlete data. While it is off, a call with athlete
 * data never goes to the Claude API, whatever the academy picked in Settings → AI: it runs on the
 * Bedrock (non-Claude) models of the model map, or is refused while Bedrock is off. There is no
 * retry and no fallback to the Claude API (fallback.ts). The academy's setting is kept: it still
 * steers calls without athlete data, and once the gate is on it steers athlete data too, so then
 * athlete data goes to the Claude API only for an academy that chose the Claude API itself
 * (`athleteDataMayUseAnthropic`: gate on AND the academy's choice). HIGH: the gate is off in
 * production until the CTO switches it on.
 *
 * ACA-2554 defaults (CTO rulings, 2 Dec 2026, g2):
 *   - The gate's production default is off in code (the flag catalogue, @academorix/api
 *     `ai.provider.anthropicAthleteData`: production false; development and staging true, test
 *     data only). The engine reads it through `athleteDataGateOn`: an unreachable flag store
 *     (`source: "defaults"`), a read that fails and a key the store does not answer all read as
 *     off, so athlete data goes to Bedrock or is refused.
 *   - An operator's per-capability override (`ai.provider.byCapability`) never carries athlete
 *     data to the Claude API. Only the gate plus the academy's own explicit Claude API choice can
 *     (`athleteDataMayUseAnthropic`): an override to the Claude API on a capability that carries
 *     athlete data resolves to Bedrock (`athlete_data_bedrock`) or, while Bedrock is off or can't
 *     serve the call, to the typed refusal `ai_athlete_data_needs_bedrock`. An override on a
 *     capability without athlete data still moves it to the Claude API. Ops shows this under the
 *     override: "Athlete data never follows this override." (`ops.flags.athleteDataNeverFollows`).
 */

export type AiProviderId = "bedrock" | "anthropic";

/**
 * The first Academorix AI notice version (`AI_NOTICE_VERSION`, "YYYY-MM-DD.N") whose words name
 * Amazon Bedrock in the EU (Sweden) as a sub-processor (apps/academorix/docs/src/internal/policies/ai-consent-texts.md A9,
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
 * The platform default while Ops has not set `ai.provider.default`: the Claude API in every
 * environment (ACA-2554, owner decision 2 Dec 2026: Claude models are not available to us on
 * Bedrock; Bedrock stays a mapped fallback route). Before it: Amazon Bedrock (ACA-2892, 30 Nov),
 * and the Claude API before that (ACA-2132). It only applies where Bedrock is allowed at all
 * (`ai.provider.bedrock` on, a notice that names it, the AI route gate): elsewhere
 * `resolveProvider` never reads the default and every call that may run runs on the Claude API.
 */
export const PLATFORM_DEFAULT_PROVIDER: AiProviderId = "anthropic";

/**
 * The provider an environment follows while Ops has not set `ai.provider.default`: the Claude API
 * in every environment now (`PLATFORM_DEFAULT_PROVIDER`), so it does not read the Encore
 * environment's name (kept as a function: the Ops switch shows the environment's default).
 */
export const environmentDefaultProvider = (): AiProviderId => PLATFORM_DEFAULT_PROVIDER;

/**
 * `ai.provider.default`: a blank or unset value follows the environment's default
 * (`environmentDefaultProvider`, the Claude API); an exact "anthropic" or "bedrock" is Ops'
 * choice; anything else (a typo) follows the environment's default too. Athlete data still meets
 * the athlete-data rule (`resolveProvider`) whatever this says.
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
 * for this request right now. It names no provider's retention and promises nothing. Since the
 * ACA-2554 gate (CTO, 2 Dec 2026) it no longer points at Settings → AI: the academy's Claude API
 * choice does not carry athlete data while the gate is off. The catalogue holds the same sentence
 * for every locale (`error.code.ai_athlete_data_needs_bedrock`: the public `errors` namespace,
 * packages/academorix/domain/assets/lang/<locale>/errors.json, ACA-3070).
 */
export const ATHLETE_DATA_REFUSED =
  "AI isn't available right now for this request: it uses athlete information, which Academorix AI sends only to Amazon Bedrock.";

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
  /**
   * The operator gate `ai.provider.anthropicAthleteData`, read from the store only (ACA-2554): the
   * master over the academy's choice for athlete data. Absent = off (athlete data never goes to the
   * Claude API).
   */
  anthropicAthleteData?: boolean;
}

/**
 * Whether a call's athlete data may go to the Claude API (ACA-2554 gate): exactly while the operator
 * gate `ai.provider.anthropicAthleteData` is on. Owner, 9 Dec 2026 (ACA-4070): academies no longer
 * choose a provider, so the gate is the only condition, and it is on in production (live before
 * counsel's written sign-off, owner's decision; counsel reviews after). Off: no route and no
 * fallback sends athlete data there. Every other guard stays where it is (the guardian AI consent
 * per child, the accepted notice, the monthly limit, no medical / safeguarding / message text in a
 * prompt, the audit). A call without athlete data may always go there. `stored` is kept on the
 * input for callers and no longer read.
 */
export function athleteDataMayUseAnthropic(i: {
  stored: string | null | undefined;
  dataClass?: AiDataClass | null;
  anthropicAthleteData?: boolean;
}): boolean {
  if (!carriesAthleteData(i.dataClass)) return true;
  return i.anthropicAthleteData === true;
}

/**
 * The rule that picked a provider: Bedrock off, an operator's per-capability override, the
 * academy's own choice, the platform default, or the athlete-data rule moving an operator's Claude
 * API route to Bedrock (`athlete_data_bedrock`, ACA-2892 fix round).
 */
export type ProviderSource =
  | "bedrock_off"
  | "capability"
  | "academy"
  | "platform"
  | "athlete_data_bedrock";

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
    // academy's own Claude API choice (Settings → AI) sends it there, and (ACA-2554 gate) only
    // while the operator gate is on: else the call is refused.
    if (!athleteDataMayUseAnthropic(i)) return { provider: null, source: "athlete_data_refused" };
    return { provider: "anthropic", source: "bedrock_off" };
  }
  const override = i.capability ? i.byCapability?.[i.capability] : undefined;
  // An override may move a call to the Claude API, or to Bedrock unless the academy chose the
  // Claude API itself.
  const decided: { provider: AiProviderId; source: ProviderSource } =
    override && !(override === "bedrock" && chosen === "anthropic")
      ? { provider: override, source: "capability" }
      : chosen
        ? { provider: chosen, source: "academy" }
        : { provider: i.platformDefault, source: "platform" };
  // ACA-2892 fix round + ACA-2554 gate: an operator's route (the platform default or an override)
  // never sends athlete data to the Claude API; only the academy's own choice does, and only while
  // the operator gate is on. Bedrock is allowed here, so the call runs there otherwise, on the
  // model map's Bedrock (non-Claude) model for its tier.
  if (decided.provider === "anthropic" && !athleteDataMayUseAnthropic(i))
    return { provider: "bedrock", source: "athlete_data_bedrock" };
  return decided;
}

/**
 * Whether the engine refuses a decided call with `ai_athlete_data_needs_bedrock` before anything is
 * spent or sent: the decision is the athlete-data refusal (Bedrock off), or an operator's Claude
 * API route moved an athlete-data call to Bedrock (`athlete_data_bedrock`) and Bedrock lacks a
 * feature the call needs (`bedrockLacks`: provider-features.ts `missingFeature("bedrock", needs)`,
 * e.g. web search), so it may not run anywhere (ACA-2892 fix round).
 */
export function athleteDataRefused(d: ProviderDecision, bedrockLacks: string | null): boolean {
  if (d.provider === null) return true;
  return d.source === "athlete_data_bedrock" && bedrockLacks !== null;
}

/**
 * The provider a read SHOWS (Settings → AI, the product's feature check, the provider check's one
 * fixed word): the decision for a call of that capability as its data class reads
 * (`dataClassOf(capability)`; no capability is read as athlete data, like most features), so the
 * screen and a product's feature check say where such a call really runs (ACA-2892 fix round:
 * an operator's Claude API route moves athlete data to Bedrock). Where that call would be refused
 * (Bedrock off), it shows the decision for a call without athlete data, which always names a
 * provider. It sends nothing itself; every real call is decided again with its own data class,
 * media included (`resolveProvider`).
 */
export function providerShown(i: Omit<ProviderInputs, "dataClass">): AiProviderId {
  const asCalled = resolveProvider({ ...i, dataClass: dataClassOf(i.capability ?? null) });
  if (asCalled.provider) return asCalled.provider;
  const d = resolveProvider({ ...i, dataClass: "none" });
  // A call without athlete data is never refused; the fallback only satisfies the type.
  return d.provider ?? PLATFORM_DEFAULT_PROVIDER;
}

/**
 * The capabilities that run on another provider than the academy's own (`providerShown` without a
 * capability), sorted by name: those an operator's override moves, and the capabilities without
 * athlete data (`NO_ATHLETE_DATA_CAPABILITIES`), which may follow an operator's Claude API route
 * that athlete data never does (ACA-2892 fix round). Settings → AI lists them, so the screen never
 * says one provider while a feature runs on the other.
 */
export function capabilityExceptions(
  i: Omit<ProviderInputs, "capability" | "dataClass">,
): { capability: string; provider: AiProviderId }[] {
  const base = providerShown(i);
  const names = new Set([...Object.keys(i.byCapability ?? {}), ...NO_ATHLETE_DATA_CAPABILITIES]);
  return [...names]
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

/**
 * The ACA-2554 athlete-data gate (`ai.provider.anthropicAthleteData`) as the engine reads it (CTO
 * 2 Dec 2026, g2): on only when the flag store answered on (`flagOnFromStore`). `read` is the
 * config answer, or null when the read itself failed (the config call threw, the key is unknown
 * to it): off. With the store reachable and no stored value, the answer is the catalogue default
 * for the environment, which is off in production. Off means athlete data never goes to the
 * Claude API: it runs on Bedrock or is refused (`resolveProvider`).
 */
export function athleteDataGateOn(
  read: { on: boolean; source?: string } | null | undefined,
): boolean {
  return read != null && read.on === true && flagOnFromStore(read);
}
