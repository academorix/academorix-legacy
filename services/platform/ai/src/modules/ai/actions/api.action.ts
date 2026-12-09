import { AI_IMAGE_CONSENT_MESSAGE, type AiNotice } from "@academorix/api";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import {
  AI_NOTICE_VERSION,
  aiCreditAllowance,
  type AssistantQualityMode,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { appMeta } from "encore.dev";
import { api, APIError, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { safety, tenancy } from "~encore/clients";
import {
  ATHLETE_DATA_REFUSED,
  ATHLETE_DATA_REFUSED_CODE,
  athleteDataGateOn,
  athleteDataRefused,
  byCapabilityFrom,
  capabilityExceptions,
  choiceOf,
  dataClassOf,
  defaultProviderFrom,
  environmentDefaultProvider,
  flagOnFromStore,
  noticeNamesBedrock,
  providerShown,
  resolveProvider,
  PROVIDER_CHOICES,
  selectableProviders,
  type AiDataClass,
} from "../../provider/functions/provider-policy.function";
import {
  NOT_WITH_PROVIDER,
  featureNotes,
  missingFeature,
  parseNeeds,
  type RequirableFeature,
} from "../../provider/functions/provider-features.function";
import {
  bedrockOffered,
  bedrockOfferRefused,
  bedrockRegionFrom,
  bedrockRegionRefused,
  tierFallbackModel,
  tierModelFrom,
  tierModelRefused,
  VISION_TEXT_FALLBACK,
} from "../functions/bedrock-policy.function";
import {
  IMAGE_NOT_READ_SYSTEM,
  IMAGE_SHAPE_REFUSED,
  IMAGE_TEXT_ONLY_REFUSED,
  checkImages,
  imageConsentProblem,
  photoSubjects,
  type AiImageInput,
  type CheckedImage,
  type EngineImage,
} from "../functions/image-input.function";
import {
  bedrockRouteGateApplies,
  bedrockRouteOpen,
  liveLegalVersion,
  routeOf as aiRouteOf,
  routeRefusalOf,
} from "../functions/bedrock-route-gate.function";
import { inferenceGeoFrom, type InferenceGeo } from "../functions/inference-geo.function";
import {
  providerHealth,
  type ProviderHealth,
} from "../../provider/functions/provider-health.function";
import {
  fallbackProvider,
  fallbackTrigger,
  modelFallbackTrigger,
  type FallbackTrigger,
} from "../functions/fallback.function";
import {
  AI_MODEL_UNAVAILABLE,
  AI_REFUSED,
  classifyProviderFailure,
  providerFailureReason,
  statusAfter,
  type ModelStatus,
} from "../../provider/functions/provider-status.function";
import { OPERATOR_FACTOR_REQUIRED, operatorFactorSatisfied } from "#lib/support-access";
import { getAuthData } from "~encore/auth";

import { can, tenantCaller } from "#lib/authz";
import type { AuthData } from "#lib/auth-data";
import { coded, guard } from "#lib/errors";
import { idempotencyActor, idempotent } from "#lib/idempotency";
import { hit, rateLimitNow } from "#lib/rate-limit";
import {
  ACADEMY_KEY_SOURCE,
  academyKeysOf,
  callKeyOf,
  holdCallKey,
} from "../functions/academy-keys.function";
import { recordAudit } from "../functions/audit-publish.function";
import { callCounter, idempotencyStore, modelStatusStore } from "../../../infra/cache";
import {
  AI_PROVIDERS,
  MODEL_ID,
  PROVIDER_SECRET,
  isTestEnv,
  providerConfigured,
  type AiProvider,
} from "../services/config.service";
import {
  ModelRefusedError,
  assertRouteApproved,
  engineFor,
  providerFailure,
  type EngineTool,
  type EngineUsage,
} from "../functions/engine.function";
import { AiSettingsRow, AiUsageRow } from "../../../database/entities/entities";
import { flags, withFlagReads } from "../functions/flag-reads.function";
import { getOrm } from "../../../database/orm";
import { redactPii } from "../functions/redact.function";
import { serveStreamSocket } from "../functions/socket-lifetime.function";
import { academyResidency, assertAcademyResidency } from "../functions/residency-gate";
import { qualityModeFor } from "../functions/quality-modes";
import {
  anthropicCallTier,
  bedrockCallTier,
  pickAnthropicModel,
  tierOf,
  type ModelTier,
} from "../functions/routing.function";
import { CREDIT_ROWS, countsAsCredit } from "../functions/usage-fold.function";
import { CHANNEL_INVALID, usageChannelOf } from "../functions/channel-metering-rule";
import {
  aiConfig,
  aiRuns,
  noticeOutdated,
  saveAiConfig,
  saveVideoOutsideUs,
  VIDEO_OUTSIDE_US_WORDING_VERSION,
  videoOutsideUsOn,
  videoWordingOutdated,
  type AiConfig,
} from "./settings-read.action";
import { addPlatformSpend, assertMonthlyBudget } from "../services/budget.service";
import { paidFrom, rowCredits } from "../../credits/functions/credits.function";
import {
  academyMemberCap,
  capabilityOff,
  creditsThisMonth,
  holdCredit,
  lockPeriod,
  maybeAlert,
  releaseHold,
  sidekickAllowance,
  tokenPricedOn,
} from "../listeners/ledger.listener";
import {
  costMicros,
  isPriced,
  meteredTokens,
  modelNotConfigured,
} from "../functions/prices.function";

/*
 * The engine's surface:
 *
 *   ai.generate      internal (expose: false) — one model call for a product capability
 *   ai.stream        internal streamInOut — the same, streamed as text deltas (closes 30 min
 *                    after it opens, ACA-3065)
 *   GET  /ai/settings   whether AI is on here, and (staff with settings.tenant.view) the
 *                       provider, which secrets are set, the cap and this month's usage
 *   PUT  /ai/settings   turn AI on/off, pick the provider, set the monthly cap
 *                       (settings.tenant.edit; idempotent; audited)
 *
 * Every call: the caller's tenant (AuthData), the academy's switch on, the provider's secret
 * set, per-user and per-academy rate limits, the monthly cap, PII redaction of everything sent,
 * one ai_usage row (counts only) and one audit record (ids + counts, never text).
 *
 * ACA-2892 (CTO, 30 Nov 2026; Anthropic declined zero data retention): a call that carries athlete
 * data (provider-policy.ts `dataClassOf`: every capability not on `NO_ATHLETE_DATA_CAPABILITIES`,
 * and every call with an image or a file) never runs on the Claude API because Bedrock is off,
 * and never falls back to it, unless the academy chose the Claude API itself in Settings → AI:
 * it is refused with `ai_athlete_data_needs_bedrock` before anything is spent or sent.
 *
 * ACA-2554 gate (CTO ruling, 2 Dec 2026): `ai.provider.anthropicAthleteData` is the master over
 * that choice. While it is off, athlete data never reaches the Claude API whatever the academy
 * picked: it runs on the model map's Bedrock (non-Claude) models, or is refused, with no retry and
 * no fallback to the Claude API. The academy's choice still steers calls without athlete data.
 */

export const AI_OFF = "Academorix AI is turned off for this academy";
/** The platform kill switch (`ai.engine` flag) is off: no academy gets AI until it is back. */
export const AI_PLATFORM_OFF = "Academorix AI is not available right now";

/**
 * The platform kill switch (apps/academorix/docs/src/internal/standards/ai.md §2.12): the `ai.engine` capability flag in the config
 * service, which a Platform Operator turns off globally without a deploy. Checked first, before
 * the academy's own switch and before any provider is contacted. Fails closed: if the flag
 * cannot be read (the config call fails, or the flag store is unreachable and only the catalogue
 * default is known), no call is made.
 */
export async function platformAiOn(): Promise<boolean> {
  return flagOnFromStore(await flags.capabilityFlag({ key: "ai.engine" }));
}

/**
 * Owner decision 2026-11-11: Academorix AI launches on the Claude API (Anthropic). Amazon Bedrock
 * may be used or chosen only while the operator-only `ai.provider.bedrock` flag is on (always on
 * in staging and production since the owner's ruling of 30 Nov 2026; a global off is the incident
 * kill switch) AND
 * the current AI notice names Bedrock (provider-policy.ts `noticeNamesBedrock`): until the notice
 * and the guardians' consent say Bedrock in the EU, the flag has no effect and saving "bedrock"
 * is refused. Every provider decision (calls, Settings → AI, a save) goes through here.
 *
 * In production the AI route gate (bedrock-route-gate.ts, ACA-2523 / ACA-2616 r3) is part of this
 * decision too: Bedrock is picked only in a Region the legal text in force names (legal v1.0:
 * eu-north-1 only), so a flag set any other way than the Ops switch routes production to the
 * Claude API instead. In every environment the hard gate (`pickFor`, engine.ts `engineFor`)
 * refuses a call the legal text does not allow, whatever decided it.
 */
async function bedrockAllowed(): Promise<boolean> {
  if (!noticeNamesBedrock(AI_NOTICE_VERSION) || !(await bedrockFlagOn())) return false;
  const envName = appMeta().environment.name;
  if (!bedrockRouteGateApplies(envName)) return true;
  const region = (await flags.capabilityText({ key: "ai.bedrock.region" })).value;
  return bedrockRouteOpen(envName, { region, legalVersion: liveLegalVersion() });
}

/**
 * ACA-2896: whether a platform call (no academy) may run on Bedrock now: the same decision as an
 * academy call's (`bedrockAllowed`: the operator's flag read from the store, the notice, the route
 * gate in production).
 */
export function platformBedrockAllowed(): Promise<boolean> {
  return bedrockAllowed();
}

/**
 * ACA-2896: a platform call's Bedrock pick (the capability's tier, model and Region allow-lists,
 * the route gate, the secret), with the same checks as an academy call's (`pickFor`).
 */
export function pickPlatformBedrock(tier: ModelTier, capability: string): Promise<ProviderPick> {
  return pickFor("bedrock", tier, [], new Set(), capability);
}

/** The operator's `ai.provider.bedrock` flag alone (only to word a refusal; never to route). */
async function bedrockFlagOn(): Promise<boolean> {
  return flagOnFromStore(await flags.capabilityFlag({ key: "ai.provider.bedrock" }));
}

/**
 * The operator gate `ai.provider.anthropicAthleteData` (ACA-2554, CTO ruling 2 Dec 2026): the
 * master for athlete data on the Claude API. On, an academy that chose the Claude API itself has
 * its athlete-data calls run there; off, no academy's does. It widens where athlete data may go,
 * so it counts as on only when read from the flag store (`athleteDataGateOn`): an unreadable
 * store, a read that fails and a key the store does not answer all read as off (CTO 2 Dec, g2;
 * the production default is off in the catalogue), and the call then runs on Bedrock or is
 * refused.
 */
async function anthropicAthleteDataOn(): Promise<boolean> {
  // One line, so the engine's flag-key list test (flag-reads.test.ts) sees the literal key.
  const read = flags.capabilityFlag({ key: "ai.provider.anthropicAthleteData" });
  return athleteDataGateOn(await read.catch((): null => null));
}

/**
 * Everything the provider decision reads, per call (switchable without a deploy): Bedrock allowed,
 * the platform default (`ai.provider.default`, the Claude API since ACA-2554), the per-capability
 * overrides (`ai.provider.byCapability`) and the athlete-data gate
 * (`ai.provider.anthropicAthleteData`). With Bedrock off the default and the overrides are not
 * even read.
 */
async function providerFlags(): Promise<{
  bedrockAllowed: boolean;
  platformDefault: AiProvider;
  byCapability: Record<string, AiProvider>;
  anthropicAthleteData: boolean;
}> {
  const [allowed, athleteGate] = await Promise.all([bedrockAllowed(), anthropicAthleteDataOn()]);
  if (!allowed)
    return {
      bedrockAllowed: false,
      platformDefault: "anthropic",
      byCapability: {},
      anthropicAthleteData: athleteGate,
    };
  const [d, c] = await Promise.all([
    flags.capabilityText({ key: "ai.provider.default" }),
    flags.capabilityText({ key: "ai.provider.byCapability" }),
  ]);
  return {
    bedrockAllowed: true,
    platformDefault: defaultProviderFrom(d.value, environmentDefaultProvider()),
    byCapability: byCapabilityFrom(c.value),
    anthropicAthleteData: athleteGate,
  };
}

/** The Bedrock Region (`ai.bedrock.region`): an offered Region only (bedrock-policy.ts). */
async function bedrockRegion(): Promise<string> {
  const value = (await flags.capabilityText({ key: "ai.bedrock.region" })).value;
  const region = bedrockRegionFrom(value);
  if (!region)
    throw coded.failedPrecondition("ai_bedrock_region_refused", bedrockRegionRefused(value.trim()));
  return region;
}

/**
 * The model id a provider's main tier is called with: the operator's `ai.model.main` (Bedrock) or
 * `ai.anthropic.model` (the Claude API) flag, read per call (switchable without a deploy), else the
 * code default (config.ts MODEL_ID). Not checked here: a caller that runs it checks the tier's
 * allow-list (`routedModel`, `tierModelFrom`).
 */
export async function modelIdFor(p: AiProvider): Promise<string> {
  const flag =
    p === "bedrock"
      ? await flags.capabilityText({ key: "ai.model.main" })
      : await flags.capabilityText({ key: "ai.anthropic.model" });
  return flag.value.trim() || MODEL_ID[p];
}

/** A Bedrock tier's model flag (literal keys, so the flag catalogue check sees every read). */
function tierFlag(tier: ModelTier): Promise<{ value: string }> {
  if (tier === "deep") return flags.capabilityText({ key: "ai.model.deep" });
  if (tier === "fast") return flags.capabilityText({ key: "ai.model.fast" });
  if (tier === "vision") return flags.capabilityText({ key: "ai.model.vision" });
  return flags.capabilityText({ key: "ai.model.main" });
}

/**
 * The model a call runs on, and the tier it was metered as (routing.ts, ACA-2616). Bedrock: the
 * capability's tier (`TIER_MAP`), else the product's own; the tier's flag must name a model on the
 * tier's allow-list, else the call is refused before anything is spent. The Claude API: the same
 * capability map (ACA-2554, owner 2 Dec 2026: the map applies to both providers), else the
 * product's own tier; fast = `ai.anthropic.smallModel`, main and deep = `ai.anthropic.model`. Deep and fast only
 * while the operator's `ai.routing.smallModel` flag is on; off, every text call runs on main. A
 * Bedrock call that carries an image runs on the vision tier (`ai.model.vision`) whatever its tier
 * and whatever the routing flag: an image never goes to a text-only model (image-input.ts). On the
 * Claude API an image call keeps the product's tier (every Claude model reads images). The
 * Assistant's quality mode (ACA-1515, quality-modes.ts), when one applies, asks for its tier
 * instead (`QUALITY_MODE_TIER`), under the same routing flag and allow-lists.
 */
export async function routedModel(
  p: AiProvider,
  asked: ModelTier,
  capability: string | null = null,
  /** The call needs vision (it carries an image, or asked for `needs: ["vision"]`). */
  vision = false,
  /** The question's quality mode (null: none applies). */
  mode: AssistantQualityMode | null = null,
): Promise<{ model: string; tier: ModelTier }> {
  const want: ModelTier =
    p === "bedrock"
      ? bedrockCallTier(capability, asked, vision, mode)
      : anthropicCallTier(capability, asked, mode);
  const routingOn =
    want === "vision" ||
    (want !== "main" && (await flags.capabilityFlag({ key: "ai.routing.smallModel" })).on);
  const tier: ModelTier = routingOn ? want : "main";
  if (p === "bedrock") {
    // Bedrock runs allow-listed models only (bedrock-policy.ts): any other id is refused, never run.
    const value = (await tierFlag(tier)).value;
    const model = tierModelFrom(tier, value);
    if (model === null)
      throw coded.failedPrecondition(
        "ai_bedrock_model_refused",
        tierModelRefused(tier, value.trim()),
      );
    return { model, tier };
  }
  const mainId = await modelIdFor(p);
  if (tier !== "fast") return { model: mainId, tier: "main" };
  const smallId = (await flags.capabilityText({ key: "ai.anthropic.smallModel" })).value;
  const picked = pickAnthropicModel({ tier, routingOn: true, mainId, smallId });
  return { model: picked.modelId, tier: picked.tier };
}

/** Which provider, model, location and Region a call runs on, and that it can do what it needs. */
export interface ProviderPick {
  provider: AiProvider;
  model: string;
  inferenceGeo: InferenceGeo;
  /** The Bedrock Region (eu-north-1); null for the Claude API (its location is `inferenceGeo`). */
  region: string | null;
  /** The model tier the call runs on (routing.ts); stored on its ai_usage row. */
  tier: ModelTier;
}

/**
 * The provider decision for one call (provider-policy.ts `resolveProvider`), then the checks that
 * hold whichever provider it is, before anything is spent or sent: what the product needs
 * (web search, vision) is there, the model and Region are allowed, the secret is set. A call that
 * carries athlete data while Bedrock is off, unless the academy chose the Claude API and the
 * ACA-2554 gate is on, is refused here (`ai_athlete_data_needs_bedrock`, ACA-2892): nothing is
 * spent or sent. With
 * Bedrock allowed, an operator's Claude API route (platform default or override) moves such a call
 * to Bedrock, and it is refused the same way when Bedrock can't do what it needs (fix round).
 */
export async function pickProvider(
  stored: string | null | undefined,
  capability: string | null,
  tier: ModelTier,
  needs: readonly RequirableFeature[] = [],
  /** Providers the academy holds its own key for (AI-D11): no platform secret needed for them. */
  own: ReadonlySet<AiProvider> = new Set(),
  /** Whether the call carries athlete data (`dataClassOf`); unknown counts as athlete data. */
  dataClass: AiDataClass | null = null,
  /** The question's quality mode (ACA-1515); null: none applies. */
  mode: AssistantQualityMode | null = null,
): Promise<ProviderPick> {
  const decision = resolveProvider({
    stored,
    ...(await providerFlags()),
    capability,
    dataClass,
  });
  // Bedrock off, or (ACA-2892 fix round) an operator's Claude API route moved this athlete-data
  // call to Bedrock and Bedrock lacks what it needs (web search): it may not go to the Claude API.
  if (athleteDataRefused(decision, missingFeature("bedrock", needs)) || decision.provider === null)
    throw coded.failedPrecondition(ATHLETE_DATA_REFUSED_CODE, ATHLETE_DATA_REFUSED);
  return pickFor(decision.provider, tier, needs, own, capability, mode);
}

/**
 * A call's data class as the engine knows it (ACA-2892): its capability, and whether it carries an
 * image or a file (an image in the request, or `needs: ["vision"]` for a step's attachments).
 */
const callDataClass = (opts: {
  capability?: string | null;
  needs?: readonly RequirableFeature[];
  images?: boolean;
}): AiDataClass =>
  dataClassOf(opts.capability ?? null, {
    media: Boolean(opts.images) || (opts.needs ?? []).includes("vision"),
  });

/**
 * The checks that hold whichever provider a call runs on, before anything is spent or sent: what
 * the product needs (web search, vision) is there, the model and Region are allowed, the secret
 * is set. The first pick and the provider fallback (AI-D9, `fallbackFor`) both pass them.
 */
async function pickFor(
  provider: AiProvider,
  asked: ModelTier,
  needs: readonly RequirableFeature[],
  own: ReadonlySet<AiProvider> = new Set(),
  capability: string | null = null,
  mode: AssistantQualityMode | null = null,
): Promise<ProviderPick> {
  const missing = missingFeature(provider, needs);
  if (missing) throw coded.failedPrecondition("ai_not_with_provider", NOT_WITH_PROVIDER[missing]);
  // A call that needs vision (every call with an image needs it, `prepare`) runs on a model that
  // reads images: on Bedrock the vision tier.
  const { model, tier } = await routedModel(
    provider,
    asked,
    capability,
    needs.includes("vision"),
    mode,
  );
  const region = provider === "bedrock" ? await bedrockRegion() : null;
  // The model must be offered in that Region (AI-D7): a pair off the allow-list never runs.
  if (region !== null && !bedrockOffered(model, region))
    throw coded.failedPrecondition("ai_bedrock_model_refused", bedrockOfferRefused(model, region));
  // The AI route gate (bedrock-route-gate.ts): the legal text in force names this provider in this
  // place (Bedrock's Region, the Claude API's inference location), or nothing is spent or sent.
  const geo = await inferenceGeo();
  assertRouteApproved(provider, region, geo);
  if (!own.has(provider) && !providerConfigured(provider))
    throw coded.failedPrecondition(
      "ai_provider_is_not_configured_set_secret",
      `AI provider ${provider} is not configured: set the ${PROVIDER_SECRET[provider]} secret`,
    );
  return { provider, model, inferenceGeo: geo, region, tier };
}

/**
 * Where Claude API inference runs: the operator's `ai.anthropic.inferenceGeo` (default "us");
 * "global" only while `ai.anthropic.globalAssessed` (read from the store) says the assessment
 * was revised for it.
 */
export async function inferenceGeo(): Promise<InferenceGeo> {
  const [geo, assessed] = await Promise.all([
    flags.capabilityText({ key: "ai.anthropic.inferenceGeo" }),
    flags.capabilityFlag({ key: "ai.anthropic.globalAssessed" }),
  ]);
  return inferenceGeoFrom(geo.value, flagOnFromStore(assessed));
}

/** Remember a provider + model's last lasting outcome (best effort; never fails a call). */
export async function rememberModel(
  provider: string,
  model: string,
  status: Exclude<ModelStatus, "unknown">,
  httpStatus: number,
) {
  if (provider === "test") return;
  await modelStatusStore
    .set({ provider, model }, { status, httpStatus, checkedAt: new Date().toISOString() })
    .catch(() => undefined);
}

async function modelStatusOf(provider: string, model: string): Promise<ModelStatus> {
  const s = await modelStatusStore.get({ provider, model }).catch(() => undefined);
  return s?.status ?? "unknown";
}

export const BEDROCK_OFF =
  "Amazon Bedrock is not available as a provider: Academorix AI runs on the Claude API";
export const BEDROCK_NOTICE_FIRST =
  "Amazon Bedrock can't be chosen until the Academorix AI notice names it: Academorix AI runs on the Claude API";
export const AI_CAP_REACHED = "This academy has used this month's AI allowance";

const USER_RULE = { bucket: "ai-user", max: 20, windowMs: 60_000 };
const TENANT_RULE = { bucket: "ai-tenant", max: 600, windowMs: 3_600_000 };
const CAPABILITY = /^[a-z][a-z0-9.-]{1,59}$/;
const MAX_SYSTEM = 8_000;
const MAX_PROMPT = 24_000;

/** Send on a stream that may already be closing (the reader is gone; nothing to do). */
async function trySend(send: () => Promise<void>): Promise<void> {
  try {
    await send();
  } catch {
    // client went away
  }
}

const rootOf = (a: AuthData) => a.grantedPaths[0]?.split(".")[0] ?? "academy";
/**
 * Whether this month's call may go ahead (row 20.32): `plan` inside the plan's allowance (or no
 * plan limit), `top_up` past it — spent from purchased credits when any are left — and `stop` at
 * the admin's monthlyCap, which top-ups never lift.
 */
export function creditSource(
  plan: string | null,
  monthlyCap: number | null,
  used: number,
): "plan" | "top_up" | "stop" {
  if (monthlyCap !== null && used >= monthlyCap) return "stop";
  const allowance = plan === null ? null : aiCreditAllowance(plan);
  return allowance === null || used < allowance ? "plan" : "top_up";
}

/**
 * Purchased AI credits left; a tenancy failure counts as none (the plan allowance holds). With
 * token pricing on, tenancy first converts any old answer pack at 2.5 credits per answer.
 */
export async function topUpRemaining(tokenPriced = false): Promise<number> {
  try {
    return (await tenancy.aiTopUpBalance(tokenPriced ? { tokenPriced } : {})).remaining;
  } catch {
    return 0;
  }
}

/** The caller's plan; a tenancy failure never blocks (as settings' plan gates do). */
export async function currentPlan(): Promise<string | null> {
  try {
    return (await tenancy.planLimits()).plan;
  } catch {
    return null;
  }
}

const monthStart = (now = new Date()) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

/**
 * The academy's AI credits used this month (inside `withTenant`): one per question (one-shot
 * calls and a tool loop's first step, C2) plus the credits metered for GPU work (video analysis
 * jobs and skills attempts, `ai_external_usage`), so both count toward the same cap and allowance.
 */
export async function monthUsed(em: EntityManager, now = new Date()): Promise<number> {
  const questions = await em.count(AiUsageRow, {
    createdAt: { $gte: monthStart(now) },
    outcome: "ok",
    // A call on the academy's own key (AI-D11) is billed by its provider: never a credit.
    source: { $ne: ACADEMY_KEY_SOURCE },
    ...CREDIT_ROWS,
  });
  const [gpu] = await em.execute<{ n: string }[]>(
    `SELECT COALESCE(SUM(credits), 0)::text AS n FROM ai_external_usage
      WHERE created_at >= ?
        AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
    [monthStart(now)],
  );
  return questions + Number(gpu?.n ?? 0);
}

export interface GenerateRequest {
  /** Which product capability asked ("coach.brief"); metered and audited. */
  capability: string;
  system: string;
  prompt: string;
  /** Default 800, at most 2000. */
  maxOutputTokens?: number;
  /** How many records the product put in the context (audited as a count). */
  contextRecords?: number;
  /**
   * "main" (default), "fast" (or the older "small": short tasks such as a title) or "deep" (item
   * 8, ACA-2616). Only a hint: on Bedrock the engine's capability map (routing.ts `TIER_MAP`) wins,
   * and deep / fast run only while the operator's routing flag is on; otherwise the main model.
   */
  tier?: string;
  /**
   * The Assistant's quality mode for this call (ACA-1515): "fast", "balanced" or "smart", never a
   * model. Read only for the Assistant's own answers while `ai.assistant.qualityModes` is on;
   * absent = the academy's default. A mode the academy locked out is refused
   * (`ai_quality_mode_locked`) before anything is spent.
   */
  qualityMode?: string | null;
  /**
   * Tools the product defines for this call (generate only, not stream). With tools the model
   * must answer with a tool call; nothing here executes it — the product validates the input
   * and shows it as a proposal before anything changes.
   */
  tools?: AiToolDefinition[];
  /**
   * The product tool loop's question this one-shot call serves (a UUID; generate only): a side
   * task of that question such as the chat's help-or-records classifier. Metered as step 0 of the
   * question, so it folds into the question's credit (ADR 0038: "a question is one turn_id plus
   * the side tasks that serve it") instead of costing one of its own, and it spends no per-user
   * rate limit (the question's first step does). The credit gate still runs.
   */
  turnId?: string;
  /**
   * Provider features the call can't do without ("webSearch", "vision"). When the provider in
   * effect lacks one, the call is refused ("… is not available with this AI provider") before
   * anything is spent or sent, never answered without it.
   */
  needs?: string[];
  /**
   * Images for the model (generate and stream; Idris r2, image-input.ts): at most 4, each a PNG,
   * JPEG, WebP or GIF as base64, at most 3 MB, with its kind: "document" or "receipt" (no person;
   * honoured only from a capability on `NO_PERSON_IMAGE_CAPABILITIES`, empty today, else treated as
   * a photo), or "photo" (it may show a child: `athleteIds` names everyone it may show, and each
   * needs BOTH a photo consent in force AND a current AI consent, else the call is refused with
   * `ai_image_consent_missing` before anything is spent or sent). On Bedrock a call with an image
   * runs on the vision tier (`ai.model.vision`); a text-only model is never sent one.
   */
  images?: AiImageInput[];
  /**
   * The channel this call serves (ACA-2751): "in_app" (default), "whatsapp", "telegram",
   * "email", "apple" or "brief". Named by the calling service (these endpoints are internal),
   * stored on the call's `ai_usage` row and audited; everything else is the in-app call's: the
   * same switches, credits, caps, limits and platform budget check. Any other word is refused
   * (`ai_channel_invalid`) before anything is spent.
   */
  channel?: string;
}

export interface AiToolDefinition {
  /** `propose_board_changes` — lower snake case, ≤ 64 characters. */
  name: string;
  description: string;
  /** The tool's input as a JSON Schema object, serialised (≤ 16 000 characters). */
  inputSchema: string;
}

export interface AiToolCall {
  name: string;
  /** The model's tool input as JSON — untrusted; the product parses and validates it. */
  input: string;
}

export interface GenerateResult {
  /** The metered call (`aic_…`). */
  id: string;
  text: string;
  /** Always true: every output is labelled AI-generated by the clients. */
  aiGenerated: boolean;
  provider: string;
  model: string;
  /** Values replaced by `[email]` / `[number]` / `[iban]` before the provider saw them. */
  redactions: number;
  /** The model's tool calls when `tools` were sent; [] otherwise. */
  toolCalls: AiToolCall[];
  /** Credits this call was charged (ADR 0038; from the ledger, never the model's text). */
  credits: number;
  /**
   * What the person should see next to the answer (@academorix/api `AiNotice`): "ai_image_not_read"
   * when the vision model was busy or down and a text model answered without the image. Absent
   * when none.
   */
  notices?: AiNotice[];
}

interface Prepared extends Admitted {
  /** The SDK retries (engine.ts `EngineRequest.maxRetries`, set by `oneShotRequest`). */
  maxRetries?: number;
  /** The question this call serves (GenerateRequest.turnId), metered as its step 0. */
  turn?: { id: string; step: number };
  system: string;
  prompt: string;
  maxOutputTokens: number;
  redactions: number;
  tools?: EngineTool[];
  /** The checked images (consent passed); empty when none. */
  images: EngineImage[];
}

const TOOL_NAME = /^[a-z][a-z0-9_]{0,63}$/;
const MAX_TOOLS = 8;
const MAX_TOOL_SCHEMA = 16_000;

/** Validates product tool definitions and parses their schemas (exported for the test). */
export function parseTools(
  tools: readonly AiToolDefinition[] | undefined,
): EngineTool[] | undefined {
  if (!tools?.length) return undefined;
  if (tools.length > MAX_TOOLS)
    throw coded.invalidArgument("ai_at_most_tools", `at most ${MAX_TOOLS} tools`);
  const seen = new Set<string>();
  return tools.map((t) => {
    if (!TOOL_NAME.test(t.name ?? "") || seen.has(t.name))
      throw coded.invalidArgument(
        "ai_tool_names_are_unique_lower_snake",
        "tool names are unique lower snake case",
      );
    seen.add(t.name);
    if (typeof t.description !== "string" || !t.description.trim() || t.description.length > 2_000)
      throw coded.invalidArgument(
        "ai_tool_needs_description_of_at_most",
        "a tool needs a description of at most 2000 characters",
      );
    if (typeof t.inputSchema !== "string" || t.inputSchema.length > MAX_TOOL_SCHEMA)
      throw coded.invalidArgument(
        "ai_tool_schema_is_at_most_characters",
        `a tool schema is at most ${MAX_TOOL_SCHEMA} characters`,
      );
    let schema: unknown;
    try {
      schema = JSON.parse(t.inputSchema);
    } catch {
      throw coded.invalidArgument("ai_tool_schema_must_be_json", "a tool schema must be JSON");
    }
    if (!schema || typeof schema !== "object" || Array.isArray(schema))
      throw coded.invalidArgument(
        "ai_tool_schema_must_be_json_schema",
        "a tool schema must be a JSON Schema object",
      );
    return {
      name: t.name,
      description: t.description,
      inputSchema: schema as Record<string, unknown>,
    };
  });
}

/** The former `ai_settings` row (read only; the Settings Service holds the values now). */
export const legacyOf = (
  row: { enabled: boolean; provider: string; monthlyCap?: number | null } | null,
): AiConfig | null =>
  row ? { enabled: row.enabled, provider: row.provider, monthlyCap: row.monthlyCap ?? null } : null;

/** The provider decision's inputs a call was admitted with (for the fallback, AI-D9). */
export interface AdmittedRoute {
  stored: string | null;
  /** The tier the product asked for (the provider's own rule picks the tier in effect). */
  tier: ModelTier;
  needs: readonly RequirableFeature[];
  /** The product capability (the Bedrock tier map reads it). */
  capability: string | null;
  /**
   * The call carries an image: it never moves to the other provider, and its vision tier's
   * text-only fallback runs without the image (image-input.ts). A call that only `needs` vision,
   * with no image, takes no fallback (it is never answered without vision).
   */
  images: boolean;
  /** The question's quality mode (ACA-1515): a fallback keeps it. Null: none applies. */
  qualityMode: AssistantQualityMode | null;
}

const routeOf = (
  stored: string | null | undefined,
  opts: {
    tier?: ModelTier;
    needs?: readonly RequirableFeature[];
    capability?: string | null;
    images?: boolean;
  },
  qualityMode: AssistantQualityMode | null,
): AdmittedRoute => ({
  stored: stored ?? null,
  tier: opts.tier ?? "main",
  needs: [...(opts.needs ?? [])],
  capability: opts.capability ?? null,
  images: opts.images ?? false,
  qualityMode,
});

/** What every model call needs before it may go ahead (generate, stream and each step). */
export interface Admitted {
  a: AuthData & { tenantID: string };
  provider: AiProvider;
  model: string;
  inferenceGeo: InferenceGeo;
  /** The Bedrock Region the call ran in; null on the Claude API. Stored on the ai_usage row. */
  region: string | null;
  /** The model tier the call runs on (routing.ts). Stored on the ai_usage row. */
  tier: ModelTier;
  /**
   * The Assistant's quality mode the call runs in (ACA-1515): a mode word, never a model. Stored
   * on the ai_usage row (`quality_mode`) and in the audit record; null when none applies.
   */
  qualityMode?: AssistantQualityMode | null;
  fromTopUp: boolean;
  /**
   * What the provider decision read, so a failed call can take its one fallback (AI-D9) through
   * the same checks: the academy's stored choice, the model tier and the features it needs.
   */
  route?: AdmittedRoute;
  /**
   * Token-priced credits (ADR 0038, `ai.credits.tokenPriced`) were on when the call was admitted:
   * the ledger paid from the plan then top-ups, sends the alerts, and released the turn's hold.
   * Off (the default): the legacy one-credit-per-question count was the gate.
   */
  tokenPriced?: boolean;
  /** The 1-credit hold this call (or its question) took at the gate; null when none. */
  holdId?: string | null;
  /** The plan's token-priced allowance and the academy's own cap, for paying and alerts. */
  allowance?: number | null;
  academyCap?: number | null;
  /**
   * Whose provider account pays (AI-D11, academy-keys.ts): "academy" = the academy's own key
   * (no credit, no cap, no fallback; the row's source is `academy_key`); absent = the platform's.
   */
  keySource?: "platform" | "academy";
}

/** The providers the academy holds a key for. */
const ownSet = (own: Partial<Record<AiProvider, string>>) =>
  new Set(Object.keys(own) as AiProvider[]);

/** Whether the picked provider runs on the academy's own key; if so, holds it for this call. */
function onAcademyKey(
  a: AuthData,
  provider: AiProvider,
  own: Partial<Record<AiProvider, string>>,
): boolean {
  const key = own[provider];
  if (!key) return false;
  holdCallKey(a, provider, key);
  return true;
}

/** First of all: a tenant, the platform kill switch, a known capability name. */
export async function gate(capability: string): Promise<AuthData & { tenantID: string }> {
  const a = tenantCaller();
  if (!(await platformAiOn())) throw coded.failedPrecondition("ai_platform_off", AI_PLATFORM_OFF);
  if (!CAPABILITY.test(capability ?? ""))
    throw coded.invalidArgument("ai_unknown_capability", "unknown capability");
  // The operator's per-capability switch (`ai.capabilities.off`): the AI-off answer, nothing spent.
  if (await capabilityOff(capability))
    throw coded.failedPrecondition("ai_platform_off", AI_PLATFORM_OFF);
  return a;
}

/**
 * The checks every model call passes after `gate` and its own input validation: the academy's
 * switch, the provider and its secret, the month's credit (C2: only for a question's first
 * step), then the rate limits (C3: the per-user limit once per question, the academy's on every
 * step). The same stable errors for generate, stream and each step.
 */
export async function admit(
  a: AuthData & { tenantID: string },
  opts: {
    chargesCredit: boolean;
    userLimit: boolean;
    tier?: ModelTier;
    /** The product tool loop's question (ai.step); the hold is released on its first meter. */
    turnId?: string | null;
    /** The product capability (for `ai.provider.byCapability`). */
    capability?: string | null;
    /** Provider features the call needs (refused before the credit when missing). */
    needs?: readonly RequirableFeature[];
    /** The call carries an image (no provider fallback; a vision fallback drops it). */
    images?: boolean;
    /** The quality mode the product asked for (ACA-1515; quality-modes.ts decides). */
    qualityMode?: unknown;
  } = {
    chargesCredit: true,
    userLimit: true,
  },
): Promise<Admitted> {
  if (await tokenPricedOn()) return admitPriced(a, opts);
  const { legacy, used } = await withTenant(await getOrm(), a, async (em) => ({
    legacy: legacyOf(await em.findOne(AiSettingsRow, {})),
    // One credit per question (C2), plus the month's GPU credits (`monthUsed`).
    used: await monthUsed(em),
  }));
  const cfg = await aiConfig(a.tenantID, legacy);
  // The switch on and the current notice accepted (a switch saved any other way reads as off).
  if (!aiRuns(cfg)) throw coded.failedPrecondition("ai_off", AI_OFF);
  // The Assistant's quality mode (ACA-1515): a mode the academy locked out is refused here,
  // before the provider, the credit and the limits.
  const mode = await qualityModeFor(opts.capability ?? null, opts.qualityMode, cfg);
  // An academy stored as "bedrock" runs on the Claude API while Bedrock is not allowed, for a
  // call without athlete data only; one with athlete data is refused then (ACA-2892).
  const own = await academyKeysOf();
  const pick = await pickProvider(
    cfg.provider,
    opts.capability ?? null,
    opts.tier ?? "main",
    opts.needs,
    ownSet(own),
    callDataClass(opts),
    mode,
  );
  // Data residency (ACA-2747 D3, residency-gate.ts): the academy's region is known, open and
  // served here, and allows this provider at this place, or nothing is spent or sent.
  await assertAcademyResidency(a, aiRouteOf(pick.provider, pick.region, pick.inferenceGeo));
  // The academy's own key (AI-D11): billed by its provider, so no credit, cap or allowance.
  const ownKey = onAcademyKey(a, pick.provider, own);
  let fromTopUp = false;
  if (opts.chargesCredit && !ownKey) {
    // The platform's monthly spend ceiling (budget.ts): a new question only, never a later step.
    // An academy's own key costs the platform nothing, so it never meets the ceiling.
    await assertMonthlyBudget();
    const source = creditSource(await currentPlan(), cfg.monthlyCap, used);
    if (source === "stop" || (source === "top_up" && (await topUpRemaining()) <= 0))
      throw coded.resourceExhausted("ai_cap_reached", AI_CAP_REACHED);
    fromTopUp = source === "top_up";
  }
  if (opts.userLimit) await hit(callCounter, USER_RULE, `${a.tenantID}:${a.userID}`);
  await hit(callCounter, TENANT_RULE, a.tenantID);
  return {
    a,
    ...pick,
    qualityMode: mode,
    fromTopUp,
    route: routeOf(cfg.provider, opts, mode),
    keySource: ownKey ? "academy" : "platform",
  };
}

/**
 * `admit` with token-priced credits on (ADR 0038 §6–§8): the same switches, provider and limits,
 * plus a priced model (an unpriced one is "not configured"), then — for a question's first step
 * or a one-shot call — the credit gate under the (tenant, month) lock: member cap → academy cap →
 * plan allowance → top-ups, with a 1-credit hold until the step is metered. The limits run after
 * the gate, so a paused member never spends their rate limit.
 */
async function admitPriced(
  a: AuthData & { tenantID: string },
  opts: {
    chargesCredit: boolean;
    userLimit: boolean;
    tier?: ModelTier;
    turnId?: string | null;
    capability?: string | null;
    needs?: readonly RequirableFeature[];
    images?: boolean;
    qualityMode?: unknown;
  },
): Promise<Admitted> {
  const legacy = await withTenant(await getOrm(), a, async (em) =>
    legacyOf(await em.findOne(AiSettingsRow, {})),
  );
  const cfg = await aiConfig(a.tenantID, legacy);
  // The switch on and the current notice accepted (a switch saved any other way reads as off).
  if (!aiRuns(cfg)) throw coded.failedPrecondition("ai_off", AI_OFF);
  // The Assistant's quality mode (ACA-1515): refused here when locked out, before any hold.
  const mode = await qualityModeFor(opts.capability ?? null, opts.qualityMode, cfg);
  const own = await academyKeysOf();
  const pick = await pickProvider(
    cfg.provider,
    opts.capability ?? null,
    opts.tier ?? "main",
    opts.needs,
    ownSet(own),
    callDataClass(opts),
    mode,
  );
  // Data residency (ACA-2747 D3, residency-gate.ts), before any hold, cap or provider.
  await assertAcademyResidency(a, aiRouteOf(pick.provider, pick.region, pick.inferenceGeo));
  // The academy's own key (AI-D11): billed by its provider, so no hold, cap or allowance.
  const ownKey = onAcademyKey(a, pick.provider, own);
  const { model, region } = pick;
  if (!isPriced(model, new Date(), region))
    throw coded.failedPrecondition("ai_model_not_configured", modelNotConfigured(model));
  // The plan's Sidekick credits (a trial its own 300; an operator's contract figure only raises
  // it). A tenancy failure reads as Pro's allowance (never "no limit").
  const allowance = await sidekickAllowance();
  const academyCap = cfg.monthlyCap;
  let fromTopUp = false;
  let holdId: string | null = null;
  if (opts.chargesCredit && !ownKey) {
    // The platform's monthly spend ceiling (budget.ts), before any hold is taken. An academy's
    // own key costs the platform nothing, so it never meets the ceiling.
    await assertMonthlyBudget();
    const hold = await holdCredit(a, {
      academyCap,
      allowance,
      topUpsLeft: await topUpRemaining(true),
      academyMemberCap: await academyMemberCap(a.tenantID),
      turnId: opts.turnId ?? null,
    });
    fromTopUp = hold.fromTopUp;
    holdId = hold.id;
  }
  try {
    if (opts.userLimit) await hit(callCounter, USER_RULE, `${a.tenantID}:${a.userID}`);
    await hit(callCounter, TENANT_RULE, a.tenantID);
  } catch (e) {
    // A rate-limited call never runs: give its hold back at once (not after 10 minutes).
    if (holdId) {
      const id = holdId;
      await withTenant(await getOrm(), a, (em) => releaseHold(em, { holdId: id, turnId: null }));
    }
    throw e;
  }
  return {
    a,
    ...pick,
    qualityMode: mode,
    fromTopUp,
    route: routeOf(cfg.provider, opts, mode),
    tokenPriced: true,
    holdId,
    allowance,
    academyCap,
    keySource: ownKey ? "academy" : "platform",
  };
}

async function prepare(req: GenerateRequest): Promise<Prepared> {
  const a = await gate(req.capability);
  // ACA-2751: the channel is one of the words or the call is refused, before any credit.
  if (usageChannelOf(req.channel) === null)
    throw coded.invalidArgument("ai_channel_invalid", CHANNEL_INVALID);
  const tools = parseTools(req.tools);
  if (typeof req.system !== "string" || req.system.length > MAX_SYSTEM)
    throw coded.invalidArgument(
      "ai_system_must_be_at_most_characters",
      `system must be at most ${MAX_SYSTEM} characters`,
    );
  if (typeof req.prompt !== "string" || !req.prompt.trim() || req.prompt.length > MAX_PROMPT)
    throw coded.invalidArgument(
      "ai_prompt_must_be_1_characters",
      `prompt must be 1–${MAX_PROMPT} characters`,
    );
  const maxOutputTokens = Math.min(Math.max(64, Math.trunc(req.maxOutputTokens ?? 800)), 2000);
  let needs: RequirableFeature[];
  try {
    needs = parseNeeds(req.needs);
  } catch {
    throw coded.invalidArgument(
      "ai_needs_lists_websearch_or_vision_only",
      "needs lists webSearch or vision only",
    );
  }
  // Web search runs only in ai.step's web mode (step.ts); a one-shot call can't ask for it.
  if (needs.includes("webSearch"))
    throw coded.invalidArgument(
      "ai_web_search_runs_in_step_web_mode_only",
      "web search runs in ai.step's web mode only",
    );
  // Images enter the engine here (Idris r2, image-input.ts): shape, then the photo + AI consent of
  // everyone a photo may show, before any credit, limit or provider is touched.
  const checked = checkImages(req.images, req.capability);
  if (!checked.ok)
    throw coded.invalidArgument("ai_image_invalid", IMAGE_SHAPE_REFUSED[checked.problem]);
  await assertImageConsent(checked.images);
  const hasImages = checked.images.length > 0;
  if (hasImages && !needs.includes("vision")) needs.push("vision");
  const turn = sideTaskTurn(req.turnId);
  const x = await admit(a, {
    chargesCredit: true,
    userLimit: !turn,
    tier: tierOf(req.tier),
    ...(turn ? { turnId: turn.id } : {}),
    capability: req.capability,
    needs,
    images: hasImages,
    qualityMode: req.qualityMode,
  });

  const s = redactPii(req.system);
  const p = redactPii(req.prompt);
  return {
    ...x,
    system: s.text,
    prompt: p.text,
    maxOutputTokens,
    redactions: s.count + p.count,
    ...(tools ? { tools } : {}),
    ...(turn ? { turn } : {}),
    images: checked.images.map((i) => ({ mediaType: i.mediaType, data: i.data })),
  };
}

/**
 * The privacy rule for images (image-input.ts `imageConsentProblem`), with the consents read from
 * safety on every call as the caller, in the caller's academy (so a withdrawal applies to the very
 * next call): a photo goes to AI only when everyone it may show has BOTH a photo consent in force
 * AND a current AI consent; a photo that names nobody is refused. Documents and receipts from a
 * no-person capability need no athlete consent; from any other capability `checkImages` already
 * made them photos. Fails closed: a safety error refuses the call.
 */
async function assertImageConsent(images: readonly CheckedImage[]): Promise<void> {
  if (!images.some((i) => i.kind === "photo")) return;
  const subjects = photoSubjects(images);
  const [photo, aiOk] = subjects.length
    ? await Promise.all([
        safety.photoConsents({ athleteIds: subjects }),
        safety.aiConsents({ athleteIds: subjects }),
      ])
    : [{ allowed: [] }, { allowed: [] }];
  const problem = imageConsentProblem(images, {
    photo: new Set(photo.allowed),
    ai: new Set(aiOk.allowed),
  });
  if (problem) throw coded.failedPrecondition("ai_image_consent_missing", AI_IMAGE_CONSENT_MESSAGE);
}

/** A side task's question (GenerateRequest.turnId): a UUID, metered as step 0; absent = none. */
function sideTaskTurn(turnId: unknown): { id: string; step: number } | undefined {
  if (turnId === undefined || turnId === null || turnId === "") return undefined;
  if (typeof turnId !== "string" || !TURN_ID_RE.test(turnId))
    throw coded.invalidArgument("ai_turn_id_invalid", "turnId must be a question id (UUID)");
  return { id: turnId, step: 0 };
}
const TURN_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** One ai_usage row + one audit record. Counts only — never the prompt or the output. */
export async function meter(
  x: Admitted & { redactions: number },
  req: Pick<GenerateRequest, "capability" | "contextRecords" | "channel">,
  e: { provider: string; model: string },
  usage: EngineUsage,
  outcome: "ok" | "error" | "aborted",
  /** A product tool loop's question and step (ai.step); absent for a one-shot call. */
  turn?: { id: string; step: number },
  /** The assistant conversation (a UUID) the question belongs to, when there is one. */
  conversationId?: string | null,
): Promise<string> {
  return (await meterRow(x, req, e, usage, outcome, turn, conversationId)).id;
}

/** How a metered row relates to a fallback (AI-D9, ACA-1388; the Bedrock model fallback, ACA-2616). */
export interface MeterOptions {
  /** The first attempt of a call that falls back: its credit hold stays for the fallback. */
  keepHold?: boolean;
  /**
   * This row is the fallback: the provider and model the first attempt ran on, and why it moved.
   * The row's own `model` is the fallback model; `fromModel` goes to `ai_usage.fallback_from`.
   */
  fallback?: { from: string; fromModel: string; trigger: FallbackTrigger };
}

/** What one metered row cost and was charged (ADR 0038). */
export interface MeteredRow {
  id: string;
  costMicros: number;
  credits: number;
}

/**
 * One ai_usage row + one audit record. Counts only — never the prompt or the output. The row's
 * provider cost (prices.ts: the model the engine picked; the test fake is priced as that model)
 * and its credits (credits.ts: its share of the question's rounded charge, `ok` rows only) are
 * written whatever `ai.credits.tokenPriced` says; with it on, the row is also paid from the plan
 * then top-ups under the (tenant, month) lock, the turn's hold is released and alerts may follow.
 */
export async function meterRow(
  x: Admitted & { redactions: number },
  req: Pick<GenerateRequest, "capability" | "contextRecords" | "channel">,
  e: { provider: string; model: string },
  usage: EngineUsage,
  outcome: "ok" | "error" | "aborted",
  turn?: { id: string; step: number },
  conversationId?: string | null,
  opts: MeterOptions = {},
): Promise<MeteredRow> {
  const id = newPublicId("aiCall");
  const contextRecords = Math.max(0, Math.trunc(req.contextRecords ?? 0));
  // ACA-2751: the channel the call served (checked at admission; never anything but a word).
  const channel = usageChannelOf(req.channel) ?? "in_app";
  const priced = isPriced(e.model, new Date(), x.region) ? e.model : x.model;
  const cost = costMicros(priced, meteredTokens(usage), {
    provider: x.provider,
    geo: x.inferenceGeo,
    region: x.region,
  });
  const conversation =
    conversationId && /^[0-9a-f-]{36}$/i.test(conversationId) ? conversationId : null;
  let charged = { credits: 0, fromTopUp: 0, source: "plan" as "plan" | "top_up" };
  // The academy's own key (AI-D11): its provider bills the academy, so the row costs the
  // platform nothing and is charged no credit.
  const ownKey = x.keySource === "academy";
  const paidMicros = ownKey ? 0 : cost.costMicros;
  await withTenant(await getOrm(), x.a, async (em) => {
    // The usage retention job (retention.ts) visits every academy that has usage rows.
    await em.execute(
      "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
      [fromPublicId("tenant", x.a.tenantID)],
    );
    // The question's earlier answered rows: this row is charged its share of the rounded total.
    const before = turn
      ? (
          await em.execute<{ cost: string | number; n: string | number }[]>(
            `SELECT COALESCE(SUM(cost_micros), 0) AS cost, COUNT(*) AS n
               FROM ai_usage WHERE turn_id = ? AND outcome = 'ok'`,
            [turn.id],
          )
        )[0]
      : undefined;
    const credits = ownKey
      ? 0
      : rowCredits(
          { okCostMicros: Number(before?.cost ?? 0), answered: Number(before?.n ?? 0) > 0 },
          { costMicros: cost.costMicros, outcome },
        );
    charged = { credits, fromTopUp: 0, source: "plan" };
    if (x.tokenPriced) {
      // Paid from the plan while any is left, then top-ups (decided under the period lock).
      if (credits > 0 && x.allowance != null) {
        await lockPeriod(em, x.a.tenantID);
        const { academy } = await creditsThisMonth(em, null);
        const p = paidFrom(academy, credits, x.allowance);
        charged = { credits, fromTopUp: p.fromTopUp, source: p.source };
      }
      if (!opts.keepHold)
        await releaseHold(em, { holdId: x.holdId ?? null, turnId: turn?.id ?? null });
    }
    em.create(AiUsageRow, {
      id,
      tenantId: x.a.tenantID,
      userId: x.a.userID,
      capability: req.capability,
      provider: e.provider,
      model: e.model,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      redactions: x.redactions,
      contextRecords,
      outcome,
      createdAt: new Date(),
      turnId: turn?.id ?? null,
      step: turn?.step ?? null,
      cacheReadTokens: usage.cacheReadTokens ?? 0,
      cacheWriteTokens: usage.cacheWriteTokens ?? 0,
      serverToolUses: usage.serverToolUses ?? 0,
      costMicros: paidMicros,
      credits: charged.credits,
      priceVersion: cost.priceVersion,
      conversationId: conversation,
      source: ownKey ? ACADEMY_KEY_SOURCE : charged.source,
      region: x.region,
      tier: x.tier,
      qualityMode: x.qualityMode ?? null,
      fallbackFrom: opts.fallback?.fromModel ?? null,
      fallbackTrigger: opts.fallback?.trigger ?? null,
      channel,
    });
    await em.flush();
  });
  // The platform's running spend this month (budget.ts; the 80% / 100% operator alert). A row on
  // the academy's own key costs the platform nothing (`paidMicros` 0).
  await addPlatformSpend(paidMicros);
  if (x.tokenPriced) {
    // ADR 0038 §8: the part past the plan allowance comes out of top-ups, oldest-expiring first.
    if (charged.fromTopUp > 0) {
      const spent = await tenancy
        .consumeAiTopUp({ count: charged.fromTopUp, tokenPriced: true })
        .catch(() => ({ consumed: false }));
      if (!spent.consumed) warn("ai top-up credits not spent", { capability: req.capability });
    }
    if (charged.credits > 0)
      await maybeAlert(x.a, { academyCap: x.academyCap ?? null, allowance: x.allowance ?? null });
  } else if (outcome === "ok" && x.fromTopUp && countsAsCredit(turn?.step)) {
    // Legacy (flag off): a question costs one credit, spent on its first answered step (C2).
    // A race may have spent the last credit meanwhile; the call already ran, so it is kept.
    const spent = await tenancy.consumeAiTopUp({}).catch(() => ({ consumed: false }));
    if (!spent.consumed) warn("ai top-up credit not spent", { capability: req.capability });
  }
  await recordAudit(x.a, x.a.tenantID, {
    action: "ai.generated",
    scopePath: rootOf(x.a),
    target: { type: "ai_call", id, label: req.capability },
    changes: [
      { field: "capability", after: req.capability, class: "internal" },
      { field: "model", after: e.model, class: "internal" },
      { field: "tier", after: x.tier, class: "internal" },
      // The Assistant's quality mode (ACA-1515): the mode word only, never a model.
      ...(x.qualityMode
        ? [{ field: "qualityMode", after: x.qualityMode, class: "internal" as const }]
        : []),
      { field: "outcome", after: outcome, class: "internal" },
      { field: "contextRecords", after: contextRecords, class: "internal" },
      { field: "redactions", after: x.redactions, class: "internal" },
      { field: "inputTokens", after: usage.inputTokens, class: "internal" },
      { field: "outputTokens", after: usage.outputTokens, class: "internal" },
      ...(turn
        ? [
            { field: "turnId", after: turn.id, class: "internal" as const },
            { field: "step", after: turn.step, class: "internal" as const },
          ]
        : []),
      ...(opts.fallback
        ? [
            { field: "fallbackFrom", after: opts.fallback.from, class: "internal" as const },
            {
              field: "fallbackFromModel",
              after: opts.fallback.fromModel,
              class: "internal" as const,
            },
            { field: "fallbackTrigger", after: opts.fallback.trigger, class: "internal" as const },
          ]
        : []),
      { field: "credits", after: charged.credits, class: "internal" },
      { field: "keySource", after: ownKey ? "academy" : "platform", class: "internal" },
      { field: "channel", after: channel, class: "internal" },
    ],
  });
  return { id, costMicros: paidMicros, credits: charged.credits };
}

export const PROVIDER_FAILED = "The AI provider didn't answer; try again in a moment";
/** A lasting failure on the academy's own key (AI-D11): the admin fixes it in Settings → AI. */
export const AI_ACADEMY_KEY_FAILED =
  "Your academy's own AI key didn't work: check it in Settings → AI";

/** A failed attempt's usage (nothing came back to count). */
const NO_USAGE: EngineUsage = { inputTokens: 0, outputTokens: 0 };

/**
 * The one fallback a failed call may take (fallback.ts). Tried in this order, and never more than
 * one per call:
 *
 *  1. The Bedrock MODEL fallback (ACA-2616): a Bedrock call that was throttled (429), timed out,
 *     overloaded or hit a 5xx moves to its tier's fallback model (`MODEL_TIER_FALLBACK`): same
 *     provider, same Region, same tier, so the academy's choice and where its data goes are
 *     unchanged. Only to a model offered (so priced) in the Region, priced when token pricing is
 *     on, and not remembered as failing.
 *  2. The provider fallback (AI-D9, ACA-1388): only on a timeout, an overload or a server error
 *     (never a 429), only to the other provider and never to one the academy turned down; only
 *     while the operator's `ai.fallback.crossProvider` switch is on (default on, ACA-2616 r3); and
 *     only when it passes what a first call passes (`fallbackProvider`): the AI route gate for the
 *     place the other provider would run in, and the academy's AI consent read again (AI on and
 *     the current notice accepted).
 *
 * Both go through the same checks as the first pick: the kill switch and the capability switch,
 * the features the call needs, the model and Region allow-list, the price (token pricing on), the
 * secret, and a model not remembered as failing. Null: the first failure stands. Never throws (a
 * fallback that can't run is no fallback). The call keeps what it was admitted with: the redacted
 * text, its credit hold and the rate limits it already spent. Both attempts get their own
 * `ai_usage` row and `ai.generated` audit record (the fallback's names the provider and model it
 * moved from and why; `ai_usage.fallback_from` / `fallback_trigger`), and both count toward the
 * academy's cap and credits, since both run on the platform's own keys. `ai.step` (step.ts) takes
 * it too, before any part of the step's answer reached the product. A call on the academy's own
 * key (AI-D11) never falls back: the platform's keys would bill Academorix for the academy's call.
 */
export async function fallbackFor(
  x: Admitted,
  e: unknown,
  capability: string,
): Promise<{
  pick: ProviderPick;
  trigger: FallbackTrigger;
  kind: "model" | "provider";
  /** The fallback reads text only: send it WITHOUT the images and add the notice (vision). */
  dropsImages: boolean;
} | null> {
  if (!x.route || x.keySource === "academy") return null;
  try {
    if (!(await platformAiOn()) || (await capabilityOff(capability))) return null;
    const byModel = await modelFallbackFor(x, e);
    if (byModel) {
      warn("ai model fallback", {
        provider: x.provider,
        from: x.model,
        to: byModel.pick.model,
        tier: x.tier,
        capability,
        trigger: byModel.trigger,
        dropsImages: byModel.dropsImages,
      });
      return { ...byModel, kind: "model" };
    }
    // A call with an image (or one that needs vision) never moves to the other provider: its one
    // fallback is the text model without the image (Idris r2 addendum), so the image never goes
    // anywhere else.
    if (x.route.images || x.route.needs.includes("vision")) return null;
    const trigger = fallbackTrigger(e);
    if (!trigger) return null;
    const [picked, crossProvider, academyConsent, regionFlag, geo] = await Promise.all([
      providerFlags(),
      crossProviderFallbackOn(),
      academyAiConsent(x.a),
      flags.capabilityText({ key: "ai.bedrock.region" }),
      inferenceGeo(),
    ]);
    const target = fallbackProvider({
      primary: x.provider,
      stored: x.route.stored,
      bedrockAllowed: picked.bedrockAllowed,
      crossProvider,
      academyConsent,
      legalVersion: liveLegalVersion(),
      bedrockRegion: regionFlag.value,
      inferenceGeo: geo,
      // ACA-2892 + ACA-2554 gate: athlete data never falls back to the Claude API while the
      // operator gate is off, whatever the academy chose; while it is on, only to the Claude API
      // the academy chose itself.
      dataClass: callDataClass(x.route),
      anthropicAthleteData: picked.anthropicAthleteData,
    });
    if (!target) return null;
    const pick = await pickFor(
      target,
      x.route.tier,
      x.route.needs,
      new Set(),
      x.route.capability,
      x.route.qualityMode,
    );
    if (x.tokenPriced && !isPriced(pick.model, new Date(), pick.region)) return null;
    // The academy's region must allow the other provider at its place too (ACA-2747 D3).
    const residency = await academyResidency(
      x.a,
      aiRouteOf(pick.provider, pick.region, pick.inferenceGeo),
    );
    if (!residency.allowed) return null;
    const status = await modelStatusOf(pick.provider, pick.model);
    if (status !== "unknown" && status !== "callable") return null;
    warn("ai provider fallback", {
      from: x.provider,
      to: pick.provider,
      model: pick.model,
      capability,
      trigger,
    });
    return { pick, trigger, kind: "provider", dropsImages: false };
  } catch {
    return null;
  }
}

/**
 * The operator's cross-provider fallback switch (`ai.fallback.crossProvider`, ACA-2616 r3): on by
 * default; off, a failed call never moves between Amazon Bedrock and the Claude API (the Bedrock
 * model fallback inside one provider still runs). Read from the store only: an outage reads as off.
 */
async function crossProviderFallbackOn(): Promise<boolean> {
  return flagOnFromStore(await flags.capabilityFlag({ key: "ai.fallback.crossProvider" }));
}

/**
 * The academy's AI consent as a first call reads it (`admit`): its switch on and the current AI
 * notice accepted, read again for a provider fallback. Fails closed: an error reads as no consent.
 */
async function academyAiConsent(a: AuthData & { tenantID: string }): Promise<boolean> {
  try {
    const legacy = await withTenant(await getOrm(), a, async (em) =>
      legacyOf(await em.findOne(AiSettingsRow, {})),
    );
    return aiRuns(await aiConfig(a.tenantID, legacy));
  } catch {
    return false;
  }
}

/**
 * The Bedrock model a call on its tier would move to (`modelFallbackFor`), from what is known
 * before the call: a Bedrock call, the tier's fallback model (a vision call WITH an image: GLM-5),
 * offered and (token-priced) priced in the Region. Null when it has none.
 */
function modelFallbackTarget(x: Admitted): { to: string; vision: boolean; region: string } | null {
  if (x.provider !== "bedrock" || x.region === null) return null;
  const vision = x.tier === "vision";
  // A vision call with no image (it only `needs` vision) is never answered without vision.
  if (vision && !x.route?.images) return null;
  const to = vision ? VISION_TEXT_FALLBACK : tierFallbackModel(x.tier, x.model);
  if (to === null || to === x.model || !bedrockOffered(to, x.region)) return null;
  if (x.tokenPriced && !isPriced(to, new Date(), x.region)) return null;
  return { to, vision, region: x.region };
}

/**
 * The engine request for a one-shot call (ai.generate / ai.stream) with its SDK retries. A call
 * that may take a Bedrock model fallback runs ONE attempt (`maxRetries: 0`) and then the tier's
 * fallback, as ai.step does (step.ts calls doStream, which never retries): with the SDK's retries
 * a throttle or an outage is answered on the same model and the fallback (for a vision call,
 * GLM-5 without the image and `ai_image_not_read`) never runs. A model fallback's own attempt is
 * final, one attempt too. Every other call keeps the SDK's default retries.
 */
function oneShotRequest(x: Prepared, fallback?: "model" | "provider"): Prepared {
  const once =
    fallback === undefined
      ? !!x.route && x.keySource !== "academy" && modelFallbackTarget(x) !== null
      : fallback === "model";
  return once ? { ...x, maxRetries: 0 } : x;
}

/**
 * The Bedrock model fallback a failed call may take (`fallbackFor` step 1), or null. A vision call
 * (Idris r2 addendum) moves to GLM-5 (`VISION_TEXT_FALLBACK`), which reads text only: it runs as a
 * main-tier call WITHOUT the image (`dropsImages`), and the answer carries `ai_image_not_read`.
 */
async function modelFallbackFor(
  x: Admitted,
  e: unknown,
): Promise<{ pick: ProviderPick; trigger: FallbackTrigger; dropsImages: boolean } | null> {
  const target = modelFallbackTarget(x);
  if (!target) return null;
  const trigger = modelFallbackTrigger(e);
  if (!trigger) return null;
  const { to, vision, region } = target;
  const status = await modelStatusOf(x.provider, to);
  if (status !== "unknown" && status !== "callable") return null;
  return {
    pick: {
      provider: x.provider,
      model: to,
      inferenceGeo: x.inferenceGeo,
      region,
      tier: vision ? "main" : x.tier,
    },
    trigger,
    dropsImages: vision,
  };
}

/**
 * The request a fallback runs: the same redacted request, and for a text-only fallback of a vision
 * call the same text WITHOUT the images plus one system line, so the answer says it could not see
 * the image. Never the image to a text-only model.
 */
function fallbackRequest(first: Prepared, pick: ProviderPick, dropsImages: boolean): Prepared {
  if (!dropsImages) return { ...first, ...pick };
  return {
    ...first,
    ...pick,
    images: [],
    system: `${first.system}\n\n${IMAGE_NOT_READ_SYSTEM}`,
  };
}

/** The notices an answer carries (a fallback that dropped the image). */
const noticesOf = (dropsImages: boolean): { notices?: AiNotice[] } =>
  dropsImages ? { notices: ["ai_image_not_read"] } : {};

/**
 * Logs why the provider failed and returns what the caller sees. Neither carries the provider's
 * own error text (review F11): the log gets the HTTP status, the provider's error type (e.g.
 * "rate_limit_error") and our classification; the caller gets one stable sentence or code.
 * Never the prompt or the output.
 */
export const logFailure = (
  e: unknown,
  engine: { provider: string; model: string },
  capability: string,
  /** The call ran on the academy's own key (AI-D11): its failure is the academy's alone. */
  academyKey = false,
) => {
  // The engine's own refusal to send an image to a text-only model (engine.ts `promptFor`): a typed
  // answer, never a provider failure (nothing was sent).
  if (e instanceof APIError && e.message === IMAGE_TEXT_ONLY_REFUSED) return e;
  const f = providerFailure(e);
  const kind = classifyProviderFailure(f);
  warn("ai provider call failed", {
    provider: engine.provider,
    model: engine.model,
    capability,
    kind,
    status: f.status,
    type: f.type,
    // Our fixed code for why (provider-status.ts), so a 400 says credit / limit / model /
    // malformed request without the provider's text ever reaching the log.
    reason: providerFailureReason(f),
  });
  // The model declined (stop_reason "refusal"): one stable code the apps show as "can't help".
  if (e instanceof ModelRefusedError) return coded.failedPrecondition("ai_refused", AI_REFUSED);
  // A rejected key, no credit, or a model this account can't use: one stable code and message,
  // never the provider's text, so the apps show a localised "AI isn't available right now";
  // Settings → AI says which (from the remembered status).
  const lasting = statusAfter(kind);
  // The academy's own key was refused, has no credit or can't use the model: say so, and never
  // mark the platform's model as failing for it.
  if (lasting && academyKey)
    return coded.failedPrecondition("ai_academy_key_failed", AI_ACADEMY_KEY_FAILED);
  if (lasting) {
    void rememberModel(engine.provider, engine.model, lasting, f.status);
    return coded.failedPrecondition("ai_model_unavailable", AI_MODEL_UNAVAILABLE);
  }
  // Rate limit, overload, a rejected request, a network error: the same sentence every time.
  return APIError.unavailable(PROVIDER_FAILED);
};

export const generate = api(
  { expose: false, auth: true, sensitive: true },
  async (req: GenerateRequest): Promise<GenerateResult> =>
    // One flag-store read for the whole call (flag-reads.ts).
    withFlagReads(() =>
      guard(async () => {
        const first = await prepare(req);
        let x = first;
        let engine = engineFor(
          x.provider,
          x.model,
          x.inferenceGeo,
          x.region ?? undefined,
          callKeyOf(x),
        );
        let res: Awaited<ReturnType<typeof engine.generate>>;
        let moved: MeterOptions = {};
        let dropped = false;
        try {
          res = await engine.generate(oneShotRequest(x));
        } catch (e) {
          const err = logFailure(e, engine, req.capability, x.keySource === "academy");
          const fb = await fallbackFor(x, e, req.capability);
          if (!fb) {
            await meter(x, req, engine, NO_USAGE, "error", x.turn);
            throw err;
          }
          // AI-D9 / ACA-2616: the first attempt is metered as an error and its credit hold kept;
          // the same redacted request runs once more on the fallback model or provider (a vision
          // call's text-only fallback without the image, Idris r2).
          await meterRow(x, req, engine, NO_USAGE, "error", x.turn, null, { keepHold: true });
          moved = { fallback: { from: x.provider, fromModel: engine.model, trigger: fb.trigger } };
          dropped = fb.dropsImages;
          x = fallbackRequest(first, fb.pick, fb.dropsImages);
          engine = engineFor(x.provider, x.model, x.inferenceGeo, x.region ?? undefined);
          try {
            res = await engine.generate(oneShotRequest(x, fb.kind));
          } catch (e2) {
            // A fallback's own failure is final.
            const err2 = logFailure(e2, engine, req.capability);
            await meterRow(x, req, engine, NO_USAGE, "error", x.turn, null, moved);
            throw err2;
          }
        }
        if (x.keySource !== "academy")
          void rememberModel(engine.provider, engine.model, "callable", 200);
        const row = await meterRow(x, req, engine, res.usage, "ok", x.turn, null, moved);
        return {
          id: row.id,
          credits: row.credits,
          text: res.text.trim(),
          aiGenerated: true,
          provider: engine.provider,
          model: engine.model,
          redactions: x.redactions,
          toolCalls: res.toolCalls,
          ...noticesOf(dropped),
        };
      }),
    ),
);

/**
 * Whether Academorix AI may run for the caller's academy right now: the platform kill switch
 * (`ai.engine`) and the academy's own switch. For AI surfaces that make no model call themselves
 * (the MCP billing tools, DPIA C11), so they obey the same two switches. Not metered.
 */
export const availability = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ai/availability" },
  async (): Promise<{
    on: boolean;
    reason: "platform_off" | "academy_off" | null;
    message: string | null;
  }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!(await platformAiOn()))
        return { on: false, reason: "platform_off", message: AI_PLATFORM_OFF };
      const legacy = await withTenant(await getOrm(), a, async (em) =>
        legacyOf(await em.findOne(AiSettingsRow, {})),
      );
      return aiRuns(await aiConfig(a.tenantID, legacy))
        ? { on: true, reason: null, message: null }
        : { on: false, reason: "academy_off", message: AI_OFF };
    }),
);

/**
 * Internal, service to service: whether one academy (`ten_…`) has Academorix AI on — its own switch
 * with the current notice accepted. For platform calls ABOUT an academy's members that run for no
 * academy session (the operator's ticket triage), so an academy that switched AI off, or never
 * accepted the notice, keeps its members' text away from the model. Not metered; the platform
 * kill switch is checked by `generatePlatform` itself.
 */
export const academyAiOn = api(
  { expose: false, method: "POST", path: "/internal/ai/academy-on" },
  async (req: { tenantId: string }): Promise<{ on: boolean }> =>
    guard(async () => {
      const legacy = await withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) =>
        legacyOf(await em.findOne(AiSettingsRow, {})),
      );
      return { on: aiRuns(await aiConfig(req.tenantId, legacy)) };
    }),
);

/**
 * Internal: whether match video AI may run for the caller's academy although its data region is
 * not the US (`ai.video.ask.outsideUs` on with the current words accepted, ACA-1422). Read by the
 * assistant for "Ask about this match" and video summaries, on top of their flags, the region, the
 * platform/ai gate, the minors rule and per-child consent. Not metered; read per call (no cache).
 */
export const videoOutsideUs = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ai/video-outside-us" },
  async (): Promise<{ on: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      return { on: videoOutsideUsOn(await aiConfig(a.tenantID, null)) };
    }),
);

export interface ProviderFeaturesRequest {
  /** The product capability asking ("assistant.web"), for `ai.provider.byCapability`. */
  capability: string;
}

export interface ProviderFeaturesResult {
  /** The provider a call for this capability would run on now. */
  provider: string;
  webSearch: boolean;
  vision: boolean;
  promptCaching: boolean;
}

/**
 * Which provider a capability runs on for the caller's academy, and what it can do (the
 * capability matrix, provider-features.ts), so a product can hide what would only be refused
 * (the assistant's web choice with Bedrock in effect). Not metered; the engine still checks
 * again on every call.
 */
export const providerFeatures = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ai/provider-features" },
  async (req: ProviderFeaturesRequest): Promise<ProviderFeaturesResult> =>
    guard(async () => {
      const a = tenantCaller();
      if (!CAPABILITY.test(req.capability ?? ""))
        throw coded.invalidArgument("ai_unknown_capability", "unknown capability");
      const legacy = await withTenant(await getOrm(), a, async (em) =>
        legacyOf(await em.findOne(AiSettingsRow, {})),
      );
      const cfg = await aiConfig(a.tenantID, legacy);
      // What a call for this capability runs on (shown only; each real call is decided again
      // with its own data class, and refused there when athlete data meets Bedrock off).
      const provider = providerShown({
        stored: cfg.provider,
        ...(await providerFlags()),
        capability: req.capability,
      });
      const f = featureNotes(provider);
      return { provider, webSearch: f.webSearch, vision: f.vision, promptCaching: f.promptCaching };
    }),
);

/** Streamed generation: send one request frame, receive `delta`s then `done` (or `error`). */
export interface StreamRequestFrame extends GenerateRequest {
  t: string;
}

export interface StreamFrame {
  /** delta | done | error */
  t: string;
  text?: string;
  id?: string;
  provider?: string;
  model?: string;
  redactions?: number;
  code?: string;
  message?: string;
  /** On `done`: the notices the answer carries (`GenerateResult.notices`); absent when none. */
  notices?: AiNotice[];
}

/**
 * ACA-3065: the socket closes 30 minutes after it opened (`serveStreamSocket`, the same cap and
 * close as presence, assistant chat and the sync sockets), so the caller is read again from
 * AuthData on reconnect. A request frame still awaited at the cap ends the socket without a
 * generation; a generation still running sends nothing more and is metered as usual.
 */
export const stream = api.streamInOut<StreamRequestFrame, StreamFrame>(
  { expose: false, auth: true, path: "/ai/stream", sensitive: true },
  async (s) =>
    serveStreamSocket(s, "generate", async (req, reply) => {
      try {
        if (req.tools?.length)
          throw coded.invalidArgument(
            "ai_tools_are_for_ai_generate_only",
            "tools are for ai.generate only",
          );
        if (req.turnId)
          throw coded.invalidArgument(
            "ai_turn_id_is_for_ai_generate_only",
            "turnId is for ai.generate only",
          );
        const first = await withFlagReads(() => guard(() => prepare(req)));
        if (!reply.open) {
          // ACA-3065: the cap fired while the call was being admitted. Nothing is generated or
          // sent; an aborted row with no usage gives the credit hold back at once.
          await meterRow(first, req, first, NO_USAGE, "aborted");
          return;
        }
        let x = first;
        let engine = engineFor(
          x.provider,
          x.model,
          x.inferenceGeo,
          x.region ?? undefined,
          callKeyOf(x),
        );
        let out = engine.stream(oneShotRequest(x));
        let sent = 0;
        const pump = async () => {
          for await (const d of out.deltas) {
            sent++;
            await reply.send({ t: "delta", text: d });
          }
          await out.done; // a refusal surfaces here, after any partial text (chat holds it unseen)
        };
        let moved: MeterOptions = {};
        let dropped = false;
        try {
          await pump();
        } catch (e) {
          const err = logFailure(e, engine, req.capability, x.keySource === "academy");
          // AI-D9: only before the first delta; text already sent is never answered again.
          const fb = sent === 0 ? await fallbackFor(x, e, req.capability) : null;
          if (!fb) {
            await meter(x, req, engine, NO_USAGE, "error");
            await trySend(() => reply.send({ t: "error", code: err.code, message: err.message }));
            return;
          }
          await meterRow(x, req, engine, NO_USAGE, "error", undefined, null, { keepHold: true });
          moved = { fallback: { from: x.provider, fromModel: engine.model, trigger: fb.trigger } };
          dropped = fb.dropsImages;
          x = fallbackRequest(first, fb.pick, fb.dropsImages);
          engine = engineFor(x.provider, x.model, x.inferenceGeo, x.region ?? undefined);
          out = engine.stream(oneShotRequest(x, fb.kind));
          try {
            await pump();
          } catch (e2) {
            // A fallback's own failure is final.
            const err2 = logFailure(e2, engine, req.capability);
            await meterRow(x, req, engine, NO_USAGE, "error", undefined, null, moved);
            await trySend(() => reply.send({ t: "error", code: err2.code, message: err2.message }));
            return;
          }
        }
        if (x.keySource !== "academy")
          void rememberModel(engine.provider, engine.model, "callable", 200);
        const id = (await meterRow(x, req, engine, await out.usage, "ok", undefined, null, moved))
          .id;
        await reply.send({
          t: "done",
          id,
          provider: engine.provider,
          model: engine.model,
          redactions: x.redactions,
          ...noticesOf(dropped),
        });
      } catch (e) {
        const err = e instanceof APIError ? e : APIError.internal("generation failed");
        await trySend(() => reply.send({ t: "error", code: err.code, message: err.message }));
      }
    }),
);

// --- settings -------------------------------------------------------------------------------

export interface AiSettingsWire {
  enabled: boolean;
  /**
   * The academy's switch is on but the notice accepted is an older version (addendum D3): AI is
   * paused until an owner or admin accepts the current `AI_NOTICE_VERSION` in Settings → AI.
   */
  noticeOutdated: boolean;
  /** The caller may change these settings (settings.tenant.edit). */
  canManage: boolean;
  /**
   * Match video AI outside the US (`ai.video.ask.outsideUs`, CTO decision 26 Nov 2026 on
   * ACA-1422): "Ask about this match" and video summaries for an academy whose data region is not
   * the US. Off by default; an owner or admin turns it on after reading the words
   * (`setting.ai.video.ask.outsideUs.description`) by sending `acceptedVideoWording` equal to
   * `wordingVersion`. `on` is the effective answer (switch on AND the current words accepted);
   * `wordingOutdated`: switched on, but older words accepted (paused until the new ones are).
   */
  videoOutsideUs: { on: boolean; wordingVersion: string; wordingOutdated: boolean };
  /**
   * The provider calls run on now (provider-policy.ts: Bedrock off → the Claude API). This and
   * the rest are for staff with settings.tenant.view; null / [] / false for everyone else.
   */
  provider: string | null;
  /** What the academy saved: "default" (follow the platform), "anthropic" or "bedrock". */
  providerChoice: string | null;
  /**
   * Capabilities the operator's `ai.provider.byCapability` runs on another provider than
   * `provider` for this academy (provider-policy.ts `capabilityExceptions`), sorted by name.
   */
  capabilityProviders: { capability: string; provider: string }[];
  /** The platform default (`ai.provider.default`, Claude API unless Bedrock is allowed). */
  defaultProvider: string | null;
  /**
   * Always false (owner ruling, 9 Dec 2026, ACA-4070): the platform chooses the provider and the
   * model; an academy turns AI on or off, accepts the notice and sets its monthly limit only.
   */
  canChooseProvider: boolean;
  /** The choices a save may send right now. */
  choices: string[];
  monthlyCap: number | null;
  providers: {
    id: string;
    configured: boolean;
    secretName: string;
    /** The model id calls use (operator flag, else the default). Shown read-only. */
    model: string;
    /** Bedrock: the Region every call runs in (eu-north-1); null for the Claude API. */
    region: string | null;
    /** The capability matrix for this provider (provider-features.ts), shown as notes. */
    features: {
      webSearch: boolean;
      vision: boolean;
      promptCaching: boolean;
      inferenceGeo: boolean;
    };
    /**
     * From the last real call or the operator's check: "not_callable" when the account can't
     * use the model (Settings → AI then says so instead of "Ready"). "unknown" before any call.
     */
    modelStatus: ModelStatus;
  }[];
  usage: {
    since: string;
    calls: number;
    inputTokens: number;
    outputTokens: number;
    /** This month's answered calls per capability (Billing → AI credits), most used first. */
    byCapability: { capability: string; calls: number }[];
  } | null;
}

/** Calls per capability, most used first (ties by name, so the order is stable). */
export function callsByCapability(
  rows: readonly { capability: string }[],
): { capability: string; calls: number }[] {
  const n = new Map<string, number>();
  for (const r of rows) n.set(r.capability, (n.get(r.capability) ?? 0) + 1);
  return [...n]
    .map(([capability, calls]) => ({ capability, calls }))
    .sort((x, y) => y.calls - x.calls || x.capability.localeCompare(y.capability));
}

async function settingsWire(a: AuthData & { tenantID: string }): Promise<AiSettingsWire> {
  const root = rootOf(a);
  const canView = can(a, "settings.tenant.view", root);
  const since = monthStart();
  // Read outside the transaction (no service call while it is open).
  const picked = canView
    ? await providerFlags()
    : { bedrockAllowed: false, platformDefault: "anthropic" as AiProvider, byCapability: {} };
  const allowBedrock = picked.bedrockAllowed;
  const region = allowBedrock
    ? bedrockRegionFrom((await flags.capabilityText({ key: "ai.bedrock.region" })).value)
    : null;
  const providers = canView
    ? await Promise.all(
        selectableProviders(AI_PROVIDERS, allowBedrock).map(async (id) => {
          const model = await modelIdFor(id);
          return {
            id,
            configured: providerConfigured(id),
            secretName: PROVIDER_SECRET[id],
            model,
            region: id === "bedrock" ? region : null,
            features: featureNotes(id),
            // A refused Bedrock model or Region can't be called: say so instead of "Ready".
            modelStatus:
              id === "bedrock" &&
              (tierModelFrom("main", model) === null ||
                region === null ||
                !bedrockOffered(model, region))
                ? ("not_callable" as const)
                : await modelStatusOf(id, model),
          };
        }),
      )
    : [];
  const legacy = await withTenant(await getOrm(), a, async (em) =>
    legacyOf(await em.findOne(AiSettingsRow, {})),
  );
  const cfg = await aiConfig(a.tenantID, legacy);
  return withTenant(await getOrm(), a, async (em) => {
    const canManage = can(a, "settings.tenant.edit", root);
    const base = {
      enabled: aiRuns(cfg),
      noticeOutdated: noticeOutdated(cfg),
      canManage,
      videoOutsideUs: {
        on: videoOutsideUsOn(cfg),
        wordingVersion: VIDEO_OUTSIDE_US_WORDING_VERSION,
        wordingOutdated: videoWordingOutdated(cfg),
      },
    };
    if (!canView)
      return {
        ...base,
        provider: null,
        providerChoice: null,
        capabilityProviders: [],
        defaultProvider: null,
        canChooseProvider: false,
        choices: [],
        monthlyCap: null,
        providers: [],
        usage: null,
      };
    const rows = await em.find(AiUsageRow, { createdAt: { $gte: since }, outcome: "ok" });
    // Calls are credits (one per question); tokens are every step's (C2).
    const credits = rows.filter((r) => countsAsCredit(r.step));
    return {
      ...base,
      // What the academy's calls run on (`providerShown`, read as athlete data like most
      // features; an operator's Claude API route never takes athlete data, ACA-2892 fix round).
      // While Bedrock is not allowed: the Claude API, where a call with athlete data is refused
      // unless the academy chose the Claude API itself.
      provider: providerShown({ stored: cfg.provider, ...picked }),
      providerChoice: choiceOf(cfg.provider),
      capabilityProviders: capabilityExceptions({ stored: cfg.provider, ...picked }),
      defaultProvider: picked.platformDefault,
      // Owner ruling, 9 Dec 2026 (ACA-4070): never an academy choice.
      canChooseProvider: false,
      choices: [],
      monthlyCap: cfg.monthlyCap,
      providers,
      usage: {
        since: since.toISOString(),
        calls: credits.length,
        inputTokens: rows.reduce((n, r) => n + r.inputTokens, 0),
        outputTokens: rows.reduce((n, r) => n + r.outputTokens, 0),
        byCapability: callsByCapability(credits),
      },
    };
  });
}

export const aiSettings = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/ai/settings" },
  async (): Promise<AiSettingsWire> => guard(async () => settingsWire(tenantCaller())),
);

interface UpdateAiSettingsRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  enabled: boolean;
  /**
   * "default" (follow the platform), "anthropic" or "bedrock" ("bedrock" only while the operator
   * allows it). Absent: keep what is stored (the choice is hidden while Bedrock is off).
   */
  provider?: string | null;
  /** Calls per calendar month; null = no academy cap. */
  monthlyCap: number | null;
  /** Turning AI on: the version of the notice the admin accepted (AI_NOTICE_VERSION). */
  acceptedNotice?: string | null;
  /**
   * Match video AI outside the US (`ai.video.ask.outsideUs`, ACA-1422). Absent or null: keep what
   * is stored. Turning it on needs `acceptedVideoWording`.
   */
  videoOutsideUs?: boolean | null;
  /** Turning it on: the words version the admin accepted (`videoOutsideUs.wordingVersion`). */
  acceptedVideoWording?: string | null;
}

export const AI_NOTICE_REQUIRED =
  "Read and accept the Academorix AI notice before turning AI on for this academy";
export const AI_VIDEO_WORDING_REQUIRED =
  "Read and accept the words about match video AI outside the US before turning it on";

export const updateAiSettings = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/ai/settings" },
  async (req: UpdateAiSettingsRequest): Promise<AiSettingsWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!can(a, "settings.tenant.edit", rootOf(a)))
        throw coded.permissionDenied(
          "ai_missing_permission_settings_tenant_edit",
          "missing permission settings.tenant.edit",
        );
      // Owner ruling, 9 Dec 2026 (ACA-4070): the platform picks the provider and model, never an
      // academy. "default" (follow the platform) or nothing is accepted; any other choice is refused.
      const sent = req.provider ?? null;
      if (sent !== null && !PROVIDER_CHOICES.some((p) => p === sent))
        throw coded.invalidArgument(
          "ai_provider_must_be_default_anthropic_or_bedrock",
          "provider must be default, anthropic or bedrock",
        );
      if (sent !== null && sent !== "default")
        throw coded.failedPrecondition(
          "ai_provider_platform_controlled",
          "Academorix chooses the AI provider and model; an academy turns AI on or off only",
        );
      const asked: string | null = sent === null ? null : "default";
      const cap = req.monthlyCap;
      if (cap !== null && (!Number.isInteger(cap) || cap < 0 || cap > 1_000_000))
        throw coded.invalidArgument(
          "ai_monthlycap_must_be_whole_number",
          "monthlyCap must be a whole number from 0 to 1000000",
        );
      if (typeof req.enabled !== "boolean")
        throw coded.invalidArgument("ai_enabled_is_required", "enabled is required");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateAiSettings",
          key: req.idempotencyKey,
        },
        async () => {
          let accepted: string | null = null;
          const legacy = await withTenant(await getOrm(), a, async (em) =>
            legacyOf(await em.findOne(AiSettingsRow, {})),
          );
          const prev = await aiConfig(a.tenantID, legacy);
          const before = legacy || prev.enabled || prev.monthlyCap !== null ? prev : null;
          // Turning AI on needs the current notice accepted (owner decision, DPIA): stored as
          // `ai.noticeAccepted` (AI runs only while it is the current version, so a new notice
          // version needs a new acceptance) and recorded in the audit event (who, when, which).
          const wasOn = aiRuns(prev);
          if (req.enabled && !wasOn) {
            if (req.acceptedNotice !== AI_NOTICE_VERSION)
              throw coded.failedPrecondition("ai_notice_required", AI_NOTICE_REQUIRED);
            accepted = AI_NOTICE_VERSION;
          }
          // Match video AI outside the US (ACA-1422): turning it on needs the current words
          // accepted, stored as `ai.video.ask.outsideUs.wordingAccepted` and audited (who, when,
          // which). Absent: the stored switch is kept.
          const videoWasOn = videoOutsideUsOn(prev);
          const videoAsked = typeof req.videoOutsideUs === "boolean" ? req.videoOutsideUs : null;
          let videoAccepted: string | null = null;
          if (videoAsked === true && !videoWasOn) {
            if (req.acceptedVideoWording !== VIDEO_OUTSIDE_US_WORDING_VERSION)
              throw coded.failedPrecondition(
                "ai_video_wording_required",
                AI_VIDEO_WORDING_REQUIRED,
              );
            videoAccepted = VIDEO_OUTSIDE_US_WORDING_VERSION;
          }
          await saveAiConfig(a.tenantID, a.userID, {
            enabled: req.enabled,
            // No provider sent: keep the stored choice (a new academy follows the platform).
            provider: asked ?? prev.provider,
            monthlyCap: cap,
            noticeAccepted: accepted,
          });
          if (videoAsked !== null)
            await saveVideoOutsideUs(a.tenantID, a.userID, videoAsked, videoAccepted);
          await recordAudit(a, a.tenantID, {
            action: "ai_settings.changed",
            scopePath: rootOf(a),
            target: { type: "ai_settings", id: a.tenantID, label: "Academorix AI" },
            changes: [
              {
                field: "enabled",
                before: wasOn,
                after: req.enabled,
                class: "public",
              },
              {
                field: "provider",
                before: before?.provider ?? null,
                after: asked ?? prev.provider,
                class: "public",
              },
              {
                field: "monthlyCap",
                before: before?.monthlyCap ?? null,
                after: cap,
                class: "public",
              },
              ...(accepted
                ? [
                    {
                      field: "noticeAccepted",
                      before: null,
                      after: accepted,
                      class: "public" as const,
                    },
                  ]
                : []),
              ...(videoAsked !== null && videoAsked !== videoWasOn
                ? [
                    {
                      field: "videoOutsideUs",
                      before: videoWasOn,
                      after: videoAsked,
                      class: "public" as const,
                    },
                  ]
                : []),
              ...(videoAccepted
                ? [
                    {
                      field: "videoWordingAccepted",
                      before: null,
                      after: videoAccepted,
                      class: "public" as const,
                    },
                  ]
                : []),
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return settingsWire(a);
        },
      );
    }),
);

// --- operator: check the configured models ----------------------------------------------------

/**
 * callable · key_rejected (401 authentication_error) · no_credit (402 billing_error) · not_callable
 * (403 / 404: the model isn't available to this key) · not_configured (no secret) · failed
 * (anything else, e.g. rate limit or overload: try again).
 */
export type ModelCheckStatus =
  | "callable"
  | "key_rejected"
  | "no_credit"
  | "not_callable"
  | "not_configured"
  | "failed";

export interface ModelCheckResult {
  provider: string;
  model: string;
  status: ModelCheckStatus;
  httpStatus: number;
  /** The provider's error type (e.g. "billing_error"), never its message; null when none. */
  errorType: string | null;
}

export interface ModelCheckWire {
  results: ModelCheckResult[];
}

/**
 * One provider's model check (the operator's checkModels and the academy's "Check now"): its model
 * id from the flag, a refused Bedrock model or Region never called, a missing secret named, else
 * one fixed one-word prompt with no academy data. The outcome is remembered for Settings → AI
 * (`rememberModel`). Never metered: no `ai_usage` row, no credit. Under `encore test` the engine is
 * the fake, so nothing reaches a provider.
 */
async function checkProviderModel(provider: AiProvider): Promise<ModelCheckResult> {
  const model = await modelIdFor(provider);
  // Bedrock: an allow-listed model in a Region that offers it; anything refused is never called.
  const region =
    provider === "bedrock"
      ? bedrockRegionFrom((await flags.capabilityText({ key: "ai.bedrock.region" })).value)
      : null;
  const geo = await inferenceGeo();
  let out: ModelCheckResult;
  if (
    provider === "bedrock" &&
    (tierModelFrom("main", model) === null || region === null || !bedrockOffered(model, region))
  )
    out = { provider, model, status: "not_callable", httpStatus: 0, errorType: null };
  // Where the legal text in force does not name it (the AI route gate): never called either.
  else if (routeRefusalOf(aiRouteOf(provider, region, geo), liveLegalVersion()) !== null)
    out = { provider, model, status: "not_callable", httpStatus: 0, errorType: null };
  else if (!providerConfigured(provider))
    out = { provider, model, status: "not_configured", httpStatus: 0, errorType: null };
  else
    try {
      await engineFor(provider, model, geo, region ?? undefined).generate({
        system: "Reply with one word.",
        prompt: "ping",
        maxOutputTokens: 16,
      });
      await rememberModel(provider, model, "callable", 200);
      out = { provider, model, status: "callable", httpStatus: 200, errorType: null };
    } catch (e) {
      // A refusal of "ping" still proves the key, credit and model work.
      if (e instanceof ModelRefusedError) {
        await rememberModel(provider, model, "callable", 200);
        out = { provider, model, status: "callable", httpStatus: 200, errorType: null };
      } else {
        const f = providerFailure(e);
        const lasting = statusAfter(classifyProviderFailure(f));
        if (lasting) await rememberModel(provider, model, lasting, f.status);
        out = {
          provider,
          model,
          status: lasting ?? "failed",
          httpStatus: f.status,
          errorType: f.type,
        };
      }
    }
  // Provider / model / status / error type only: never a key or the provider's message.
  warn("ai model check", {
    provider,
    model,
    status: out.status,
    httpStatus: out.httpStatus,
    errorType: out.errorType,
  });
  return out;
}

/** "Check now" in Settings → AI: one per academy a minute. */
const PROVIDER_CHECK_RULE = { bucket: "ai-provider-check", max: 1, windowMs: 60_000 };

export interface AiProviderCheckWire {
  /** The provider in effect for the academy, and what the check found (as checkModels says it). */
  result: { provider: string; model: string; status: ModelCheckStatus };
  /** Settings → AI after the check (its status line now reads the recorded outcome). */
  settings: AiSettingsWire;
}

/**
 * Owners / admins (settings.tenant.edit): run the operator's model check for the academy's provider
 * in effect (the Claude API, or Bedrock GLM-5 in eu-north-1), so Settings → AI shows "Ready" only
 * after a call that worked. Refused while the platform kill switch (`ai.engine`) is off; once a
 * minute per academy (a retry with the same Idempotency-Key answers the first result); never
 * metered or charged. The academy's own AI switch may be off: checking comes before turning on.
 */
export const checkAiProvider = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/ai/settings/check" },
  async (req: { idempotencyKey: Header<"Idempotency-Key"> }): Promise<AiProviderCheckWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!can(a, "settings.tenant.edit", rootOf(a)))
        throw coded.permissionDenied(
          "ai_missing_permission_settings_tenant_edit",
          "missing permission settings.tenant.edit",
        );
      if (!(await platformAiOn()))
        throw coded.failedPrecondition("ai_platform_off", AI_PLATFORM_OFF);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "checkAiProvider",
          key: req.idempotencyKey,
        },
        async () => {
          // Counted at the rate-limit clock: the wall clock, which encore test pins (ACA-2912).
          await hit(callCounter, PROVIDER_CHECK_RULE, a.tenantID, rateLimitNow());
          const legacy = await withTenant(await getOrm(), a, async (em) =>
            legacyOf(await em.findOne(AiSettingsRow, {})),
          );
          const cfg = await aiConfig(a.tenantID, legacy);
          // The check sends one fixed word, no academy data: the provider the academy's calls run
          // on (`providerShown`).
          const provider = providerShown({
            stored: cfg.provider,
            ...(await providerFlags()),
          });
          const r = await checkProviderModel(provider);
          return {
            result: { provider: r.provider, model: r.model, status: r.status },
            settings: await settingsWire(a),
          };
        },
      );
    }),
);

/**
 * Platform Operators only: make one tiny real call per provider whose secret is set (Bedrock only
 * while `ai.provider.bedrock` is on; nothing at all while `ai.engine` is off), with the
 * model id calls use now, and record whether it is callable (Settings → AI reads the result).
 * The log carries provider / model / status only — never a key or the provider's text. No
 * academy data is sent (the prompt is a fixed word). Never run in tests: the test environment
 * refuses it.
 */
export const checkModels = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/ai/operator/check-models",
    // Operator-only (checked below): without this tag the support-access middleware answers an
    // operator outside an impersonation session `not_found`, so the check was unreachable.
    tags: ["operator-system"],
  },
  async (): Promise<ModelCheckWire> =>
    guard(async () => {
      const a = getAuthData() as AuthData | null;
      if (!a?.operator || a.actingFor)
        throw coded.permissionDenied("ai_platform_operators_only", "platform operators only");
      if (!operatorFactorSatisfied(a))
        throw coded.permissionDenied("ai_operator_factor_required", OPERATOR_FACTOR_REQUIRED);
      // The kill switch holds here too: with ai.engine off no provider is called at all.
      if (!(await platformAiOn()))
        throw coded.failedPrecondition("ai_platform_off", AI_PLATFORM_OFF);
      if (isTestEnv())
        throw coded.failedPrecondition(
          "ai_model_check_never_runs_in_tests",
          "the model check never runs in tests",
        );
      const results: ModelCheckResult[] = [];
      // Bedrock is checked (called) only while its operator flag allows it.
      for (const provider of selectableProviders(AI_PROVIDERS, await bedrockAllowed()))
        results.push(await checkProviderModel(provider));
      return { results };
    }),
);

export interface ProviderHealthLine {
  provider: string;
  /** The model id calls use now (operator flag, else the default). */
  model: string;
  /** Bedrock: the Region calls run in; null for the Claude API or a refused Region. */
  region: string | null;
  configured: boolean;
  /** Whether the operator flag lets calls use it (always true for the Claude API). */
  allowed: boolean;
  /** One word for the Ops screen (provider-health.ts). */
  health: ProviderHealth;
  /** The last recorded outcome for this provider + model ("unknown" before any). */
  status: ModelStatus;
  /** The provider's HTTP status at that outcome (0: never called); null before any. */
  httpStatus: number | null;
  /** When that outcome was recorded (ISO); null before any. */
  checkedAt: string | null;
}

export interface ProviderHealthWire {
  /** The platform kill switch `ai.engine`. */
  engineOn: boolean;
  providers: ProviderHealthLine[];
}

/**
 * Platform Operators only: the health line per provider for Ops > System health (AI-D10,
 * ACA-1389). Reads what is recorded (the last real call or model check, kept 30 days) and the
 * flags; never calls a provider, so it is safe to read every minute and in tests. Carries
 * provider / model / status / time only — never a key, a secret's value or the provider's text.
 */
export const providerHealthLines = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/ai/operator/providers",
    tags: ["operator-system"],
  },
  async (): Promise<ProviderHealthWire> =>
    guard(async () => {
      const a = getAuthData() as AuthData | null;
      if (!a?.operator || a.actingFor)
        throw coded.permissionDenied("ai_platform_operators_only", "platform operators only");
      if (!operatorFactorSatisfied(a))
        throw coded.permissionDenied("ai_operator_factor_required", OPERATOR_FACTOR_REQUIRED);
      const [engineOn, allowBedrock] = await Promise.all([platformAiOn(), bedrockAllowed()]);
      const region = bedrockRegionFrom(
        (await flags.capabilityText({ key: "ai.bedrock.region" })).value,
      );
      const now = new Date();
      const providers = await Promise.all(
        [...AI_PROVIDERS].sort().map(async (provider): Promise<ProviderHealthLine> => {
          const model = await modelIdFor(provider);
          const allowed = provider !== "bedrock" || allowBedrock;
          const configured = providerConfigured(provider);
          const refused =
            provider === "bedrock" &&
            (tierModelFrom("main", model) === null ||
              region === null ||
              !bedrockOffered(model, region));
          const saved = await modelStatusStore.get({ provider, model }).catch(() => undefined);
          const status: ModelStatus = refused ? "not_callable" : (saved?.status ?? "unknown");
          const checkedAt = saved?.checkedAt ?? null;
          return {
            provider,
            model,
            region: provider === "bedrock" ? region : null,
            configured,
            allowed,
            health: providerHealth({
              engineOn,
              allowed,
              configured,
              status,
              // A refused Bedrock model or Region fails without any call.
              checkedAt: refused ? now.toISOString() : checkedAt,
              now,
            }),
            status,
            httpStatus: refused ? 0 : (saved?.httpStatus ?? null),
            checkedAt,
          };
        }),
      );
      return { engineOn, providers };
    }),
);
