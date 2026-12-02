import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { getAuthData } from "~encore/auth";

import type { AuthData } from "#lib/auth-data";
import { coded, guard } from "#lib/errors";
import { hit } from "#lib/rate-limit";
import { OPERATOR_FACTOR_REQUIRED, operatorFactorSatisfied } from "#lib/support-access";
import { AI_PLATFORM_OFF, inferenceGeo, platformAiOn, rememberModel } from "./api.action";
import {
  MODEL_TIER_ALLOW,
  MODEL_TIERS,
  bedrockOffered,
  bedrockRegionFrom,
  bedrockRegionRefused,
  fallbackModelFor,
  tierModelFrom,
  type ModelTier,
} from "../functions/bedrock-policy.function";
import { callCounter } from "../../../infra/cache";
import { PROVIDER_SECRET, providerConfigured } from "../services/config.service";
import {
  ModelRefusedError,
  assertRouteApproved,
  bedrockExceptionName,
  engineFor,
  providerFailure,
} from "../functions/engine.function";
import { flags, withFlagReads } from "../functions/flag-reads.function";
import type { InferenceGeo } from "../functions/inference-geo.function";
import {
  classifyProviderFailure,
  statusAfter,
} from "../../provider/functions/provider-status.function";

/*
 * The model tiers' staging smoke check (ACA-2616): Platform Operators only, after a staging roll.
 *
 *   POST /ai/operator/tier-smoke
 *
 * Calls every model on any tier's allow-list ONCE, through the engine's real Bedrock path
 * (`engineFor`: the model's adapter, the Region in effect, the platform's Bedrock API key), with a
 * fixed one-word prompt and no academy data, and answers pass / fail / skipped per model plus each
 * tier's model in effect and its fallback. A model with no offer in the Region (no confirmed price,
 * e.g. gpt-oss-20b today) is skipped, never called. Never metered (no `ai_usage` row, no credit);
 * each outcome is remembered for the provider health line and the fallback (`rememberModel`), like
 * the operator's model check. The log carries model / status / HTTP status / error type only, never
 * a key or the provider's text.
 *
 * It does not need `ai.provider.bedrock` on (a fixed "ping" carries no personal data), but it holds
 * the kill switch (`ai.engine`), needs the Bedrock secret, and obeys the AI route gate
 * (bedrock-route-gate.ts: the legal text in force names the Region) like every call. Three runs
 * per operator per 10 minutes. How to run it: apps/academorix/docs/src/internal/runbooks/ai-incidents.md "Model tiers: staging
 * smoke check" (packages/academorix/cli/src/core/scripts/deploy/ai-tier-smoke.script.mjs).
 * Under `encore test` the engine is the Mantle fake, so nothing reaches AWS.
 */

export type TierSmokeStatus = "pass" | "fail" | "skipped";

export interface TierSmokeModel {
  model: string;
  /** The tiers whose allow-list names it. */
  tiers: ModelTier[];
  /** The tiers whose flag runs it now. */
  inEffectFor: ModelTier[];
  status: TierSmokeStatus;
  /**
   * Why it failed or was skipped: "not_offered" (no offer, so no price, in the Region: never
   * called), "key_rejected" · "no_credit" · "not_callable" (a lasting failure) or "failed" (any
   * other: a throttle, an outage, a network error). Null on a pass.
   */
  reason: string | null;
  /** The provider's HTTP status (0: none, or not called). */
  httpStatus: number;
  /**
   * The Bedrock exception name (e.g. "ThrottlingException", "AccessDeniedException": the
   * `x-amzn-errortype` header, which Mantle sends beside an OpenAI-shaped body), else the body's
   * error type; never the provider's text; null when none.
   */
  errorType: string | null;
  /** How long the call took (0: not called). */
  latencyMs: number;
}

export interface TierSmokeTier {
  tier: ModelTier;
  /** The model the tier's flag runs now; null when the stored value is refused. */
  model: string | null;
  /**
   * Where a throttle or an outage moves it; null when it has no fallback offered here. For the
   * vision tier: GLM-5, which answers without the image.
   */
  fallback: string | null;
}

export interface TierSmokeWire {
  region: string;
  tiers: TierSmokeTier[];
  models: TierSmokeModel[];
  /** Every model in effect (and every offered fallback) passed. */
  pass: boolean;
}

/** The fixed probe: one word, no academy data. */
const PROBE = { system: "Reply with one word.", prompt: "ping", maxOutputTokens: 32 };

/** Three runs per operator per 10 minutes (each run makes up to five small real calls). */
const SMOKE_RULE = { bucket: "ai-tier-smoke", max: 3, windowMs: 600_000 };

interface Probe {
  status: "pass" | "fail";
  /** A lasting failure (key rejected, no credit, model not callable); null otherwise. */
  lasting: ReturnType<typeof statusAfter>;
  httpStatus: number;
  errorType: string | null;
}

/** One model's probe through the engine's real Bedrock path. */
async function probe(model: string, region: string, geo: InferenceGeo): Promise<Probe> {
  try {
    await engineFor("bedrock", model, geo, region).generate(PROBE);
    return { status: "pass", lasting: null, httpStatus: 200, errorType: null };
  } catch (e) {
    // A refusal of "ping" still proves the key, the access and the model work.
    if (e instanceof ModelRefusedError)
      return { status: "pass", lasting: null, httpStatus: 200, errorType: null };
    const f = providerFailure(e);
    return {
      status: "fail",
      lasting: statusAfter(classifyProviderFailure(f)),
      httpStatus: f.status,
      errorType: bedrockExceptionName(e) ?? f.type,
    };
  }
}

/**
 * The smoke run itself (the endpoint's checks done): every allow-listed model once, in tier order
 * (deep, main, fast, vision) without repeats. Exported for the test. The probe is text only, so the
 * vision model is checked as a text call (proving key, access and model); no image is ever sent.
 */
export async function runTierSmoke(
  region: string,
  inEffect: Readonly<Record<ModelTier, string | null>>,
  geo: InferenceGeo,
): Promise<TierSmokeWire> {
  const order = [...new Set(MODEL_TIERS.flatMap((t) => MODEL_TIER_ALLOW[t]))];
  const models: TierSmokeModel[] = [];
  for (const model of order) {
    const tiers = MODEL_TIERS.filter((t) => MODEL_TIER_ALLOW[t].includes(model));
    const inEffectFor = MODEL_TIERS.filter((t) => inEffect[t] === model);
    if (!bedrockOffered(model, region)) {
      models.push({
        model,
        tiers,
        inEffectFor,
        status: "skipped",
        reason: "not_offered",
        httpStatus: 0,
        errorType: null,
        latencyMs: 0,
      });
      continue;
    }
    const started = Date.now();
    const r = await probe(model, region, geo);
    const latencyMs = Date.now() - started;
    if (r.status === "pass") await rememberModel("bedrock", model, "callable", 200);
    else if (r.lasting) await rememberModel("bedrock", model, r.lasting, r.httpStatus);
    const reason = r.status === "pass" ? null : (r.lasting ?? "failed");
    warn("ai tier smoke", {
      model,
      status: r.status,
      reason,
      httpStatus: r.httpStatus,
      errorType: r.errorType,
    });
    models.push({
      model,
      tiers,
      inEffectFor,
      status: r.status,
      reason,
      httpStatus: r.httpStatus,
      errorType: r.errorType,
      latencyMs,
    });
  }
  const tiers: TierSmokeTier[] = MODEL_TIERS.map((tier) => {
    const model = inEffect[tier];
    const to = model === null ? null : fallbackModelFor(tier, model);
    return { tier, model, fallback: to !== null && bedrockOffered(to, region) ? to : null };
  });
  const needed = new Set(
    tiers.flatMap((t) => [t.model, t.fallback]).filter((m): m is string => m !== null),
  );
  const pass =
    tiers.every((t) => t.model !== null) &&
    models.filter((m) => needed.has(m.model)).every((m) => m.status === "pass");
  return { region, tiers, models, pass };
}

/** A Platform Operator outside a support session, with a second factor on this sign-in. */
function requirePlatformOperator(): AuthData {
  const a: AuthData | null = getAuthData();
  if (!a?.operator || a.actingFor)
    throw coded.permissionDenied("ai_platform_operators_only", "platform operators only");
  if (!operatorFactorSatisfied(a))
    throw coded.permissionDenied("ai_operator_factor_required", OPERATOR_FACTOR_REQUIRED);
  return a;
}

export const tierSmoke = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/ai/operator/tier-smoke",
    // Operator-only (checked below), like checkModels: reachable outside a support session.
    tags: ["operator-system"],
  },
  async (): Promise<TierSmokeWire> =>
    withFlagReads(() =>
      guard(async () => {
        const a = requirePlatformOperator();
        if (!(await platformAiOn()))
          throw coded.failedPrecondition("ai_platform_off", AI_PLATFORM_OFF);
        if (!providerConfigured("bedrock"))
          throw coded.failedPrecondition(
            "ai_provider_is_not_configured_set_secret",
            `AI provider bedrock is not configured: set the ${PROVIDER_SECRET.bedrock} secret`,
          );
        const regionValue = (await flags.capabilityText({ key: "ai.bedrock.region" })).value;
        const region = bedrockRegionFrom(regionValue);
        if (region === null)
          throw coded.failedPrecondition(
            "ai_bedrock_region_refused",
            bedrockRegionRefused(regionValue.trim()),
          );
        // The AI route gate (bedrock-route-gate.ts): Bedrock runs only where the legal text in
        // force names it, in every environment, so a refused Region is refused here with the
        // Ops sentence before any model is called.
        assertRouteApproved("bedrock", region, await inferenceGeo());
        await hit(callCounter, SMOKE_RULE, a.userID);
        const [deep, main, fast, vision] = await Promise.all([
          flags.capabilityText({ key: "ai.model.deep" }),
          flags.capabilityText({ key: "ai.model.main" }),
          flags.capabilityText({ key: "ai.model.fast" }),
          flags.capabilityText({ key: "ai.model.vision" }),
        ]);
        return runTierSmoke(
          region,
          {
            deep: tierModelFrom("deep", deep.value),
            main: tierModelFrom("main", main.value),
            fast: tierModelFrom("fast", fast.value),
            vision: tierModelFrom("vision", vision.value),
          },
          await inferenceGeo(),
        );
      }),
    ),
);
