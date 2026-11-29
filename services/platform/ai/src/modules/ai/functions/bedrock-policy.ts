/*
 * Amazon Bedrock: ONE adapter (engine.ts, the Chat Completions API on the `bedrock-mantle`
 * endpoint; the Converse API on `bedrock-runtime` answers "Operation not allowed" for our account)
 * and a model allow-list by Region (AI-D7, ACA-1383), replacing the single GLM-5 lock of the owner
 * decision of 2026-11-12.
 *
 * `BEDROCK_OFFERS` is the allow-list: each entry is one model in one Region, with the area that
 * Region belongs to (EU, US or the UAE). It lives in @academorix/api (bedrock-offers.ts), the ONE
 * source the operator flags' formats are derived from too (`ai.bedrock.region` enum,
 * `BEDROCK_MODEL_ID` pattern), so the door and the server can never disagree. A model runs only in
 * a Region where it has an offer, and only while the price table in force prices it there
 * (prices.ts `regional`; prices.test.ts proves every offer is priced). The Region setting
 * (`ai.bedrock.region`) accepts any Region that holds at least one offer; a Region we know of but
 * where nothing is offered is refused.
 *
 * Today's offers: Z.ai GLM-5 (`zai.glm-5`) In-Region in eu-north-1 (the default), us-east-1,
 * us-east-2 and us-west-2 (AWS model card and AWS Price List read 2026-11-27; see
 * bedrock-offers.ts). Adding an offer means: confirm the model is In-Region there in the AWS model
 * card and priced in the AWS Price List, add its regional price to a NEW price table, add the
 * entry in bedrock-offers.ts, and widen the capability matrix (provider-features.ts) only on
 * purpose.
 *
 * The model tiers (ACA-2616): `ai.model.deep`, `ai.model.main`, `ai.model.fast` and (Idris r2)
 * `ai.model.vision` name each tier's model, checked against the tier's allow-list (`MODEL_TIER_ALLOW` in bedrock-offers.ts);
 * `ai.bedrock.region` names the Region. All are read per call, and only allowed values pass: an
 * empty value means the default (the tier's default; eu-north-1), and anything else is REFUSED
 * (the call answers failed_precondition before a provider is contacted), never silently replaced.
 * A tier's model must also be offered in the Region (`bedrockOffered`), so it is always priced.
 * Pure.
 */

import {
  BEDROCK_MODEL,
  BEDROCK_MODELS,
  BEDROCK_OFFERS,
  BEDROCK_REGION,
  BEDROCK_REGION_AREA,
  BEDROCK_REGIONS,
  MODEL_TIER_ALLOW,
  MODEL_TIER_FALLBACK,
  MODEL_TIER_FLAG,
  VISION_TEXT_FALLBACK,
  type BedrockArea,
  type ModelTier,
} from "@academorix/api";

export {
  BEDROCK_AREAS,
  BEDROCK_MODEL,
  BEDROCK_MODELS,
  BEDROCK_OFFERS,
  BEDROCK_REGION,
  BEDROCK_REGION_AREA,
  BEDROCK_REGIONS,
  MODEL_TIER_ALLOW,
  MODEL_TIER_DEFAULT,
  MODEL_TIER_FALLBACK,
  MODEL_TIER_FLAG,
  MODEL_TIER_PARKED,
  MODEL_TIERS,
  TEXT_MODEL_TIERS,
  VISION_TEXT_FALLBACK,
  bedrockAdapterOf,
  bedrockTakesImages,
  tierModelFrom,
  type BedrockAdapter,
  type BedrockArea,
  type BedrockOffer,
  type ModelTier,
  type TextModelTier,
} from "@academorix/api";

/** The area a Region is in, or null when it is not one Academorix may use. */
export const bedrockAreaOf = (region: string): BedrockArea | null =>
  BEDROCK_REGION_AREA[region] ?? null;

/** The model a Bedrock flag names: empty → the default; on the allow-list → it; else → null. */
export function bedrockModelFrom(value: string | null | undefined): string | null {
  const v = (value ?? "").trim();
  if (!v) return BEDROCK_MODEL;
  return BEDROCK_MODELS.includes(v) ? v : null;
}

/** The Region `ai.bedrock.region` names: empty → the default; offered → it; else → null. */
export function bedrockRegionFrom(value: string | null | undefined): string | null {
  const v = (value ?? "").trim();
  if (!v) return BEDROCK_REGION;
  return BEDROCK_REGIONS.includes(v) ? v : null;
}

/** Whether this model is offered in this Region (both already passed their own check). */
export const bedrockOffered = (model: string, region: string): boolean =>
  BEDROCK_OFFERS.some((o) => o.model === model && o.region === region);

/** The Regions a model is offered in. */
export const bedrockRegionsFor = (model: string): string[] =>
  BEDROCK_OFFERS.filter((o) => o.model === model).map((o) => o.region);

export const bedrockModelRefused = (value: string) =>
  `Bedrock model ${value.slice(0, 100)} is not allowed: Academorix AI runs ${BEDROCK_MODELS.join(", ")} only`;

export const bedrockRegionRefused = (value: string) =>
  `Bedrock Region ${value.slice(0, 40)} is not allowed: Academorix AI runs in ${BEDROCK_REGIONS.join(", ")} only`;

export const bedrockOfferRefused = (model: string, region: string) =>
  `Bedrock model ${model.slice(0, 100)} is not offered in ${region.slice(0, 40)}: it runs in ${
    bedrockRegionsFor(model).join(", ") || "no Region"
  } only`;

export const tierModelRefused = (tier: ModelTier, value: string) =>
  `Bedrock model ${value.slice(0, 100)} is not allowed for the ${tier} tier (${MODEL_TIER_FLAG[tier]}): it runs ${MODEL_TIER_ALLOW[tier].join(", ")} only`;

/** The model a tier's call moves to on a throttle or an outage (bedrock-offers.ts), or null. */
export const tierFallbackModel = (tier: ModelTier, model: string): string | null =>
  MODEL_TIER_FALLBACK[tier][model] ?? null;

/**
 * Where a call on `tier` goes on a throttle or an outage, for display and the smoke check: the
 * tier's own fallback, or for the vision tier GLM-5 answering WITHOUT the image
 * (`VISION_TEXT_FALLBACK`, Idris r2 addendum). Null when none.
 */
export const fallbackModelFor = (tier: ModelTier, model: string): string | null =>
  tier === "vision" ? VISION_TEXT_FALLBACK : tierFallbackModel(tier, model);

/**
 * Why a tier may not run `model` in `region` (the Ops write and the provider switch's Region
 * change check it; every call checks it again): off the tier's allow-list, or not offered (so not
 * priced) in the Region. Null when it may.
 */
export function tierProblem(
  tier: ModelTier,
  model: string,
  region: string,
): "model_refused" | "model_not_in_region" | null {
  if (!MODEL_TIER_ALLOW[tier].includes(model)) return "model_refused";
  if (!bedrockOffered(model, region)) return "model_not_in_region";
  return null;
}
