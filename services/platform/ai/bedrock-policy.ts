/*
 * Amazon Bedrock: ONE adapter (engine.ts, the Chat Completions API on the `bedrock-mantle`
 * endpoint; the Converse API on `bedrock-runtime` answers "Operation not allowed" for our account)
 * and a model allow-list by Region (AI-D7, ACA-1383), replacing the single GLM-5 lock of the owner
 * decision of 2026-11-12.
 *
 * `BEDROCK_OFFERS` is the allow-list: each entry is one model in one Region, with the area that
 * Region belongs to (EU, US or the UAE). A model runs only in a Region where it has an offer, and
 * only while the price table in force prices it there (prices.ts `regional`; prices.test.ts proves
 * every offer is priced). The Region setting (`ai.bedrock.region`) accepts any Region that holds
 * at least one offer, so it widens to EU, US and UAE Regions as offers are added there; a Region
 * we know of but where nothing is offered is refused.
 *
 * Today's offers: Z.ai GLM-5 (`zai.glm-5`) In-Region in eu-north-1 (Stockholm), its only Region on
 * both endpoints (no geo or global inference profile; the AWS model card,
 * https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-zai-glm-5.html, read
 * 2026-11-12). Adding an offer means: confirm the model is In-Region there in the AWS model card,
 * add its regional price to a NEW price table, add the entry below, and widen the capability
 * matrix (provider-features.ts) only on purpose.
 *
 * The operator flags `ai.bedrock.model`, `ai.bedrock.smallModel` and `ai.bedrock.region` stay
 * readable per call, but only allowed values pass: an empty value means the default (GLM-5 in
 * eu-north-1), and anything else is REFUSED (the call answers failed_precondition before a provider
 * is contacted), never silently replaced. Pure.
 */

/** Where a Bedrock Region is: the areas an academy's data may be processed in. */
export const BEDROCK_AREAS = ["eu", "us", "uae"] as const;
export type BedrockArea = (typeof BEDROCK_AREAS)[number];

/** The Regions Academorix may point Bedrock at, by area (an offer is still needed to run there). */
export const BEDROCK_REGION_AREA: Readonly<Record<string, BedrockArea>> = {
  "eu-north-1": "eu",
  "eu-central-1": "eu",
  "eu-west-1": "eu",
  "eu-west-3": "eu",
  "us-east-1": "us",
  "us-east-2": "us",
  "us-west-2": "us",
  "me-central-1": "uae",
};

export interface BedrockOffer {
  /** The Bedrock model id, exactly as the Mantle endpoint takes it. */
  model: string;
  /** The Region the request is sent to and processed in (In-Region only, no profiles). */
  region: string;
}

/** The allow-list: one entry per model per Region. */
export const BEDROCK_OFFERS: readonly BedrockOffer[] = [
  { model: "zai.glm-5", region: "eu-north-1" },
];

/** The default model and Region (what an empty flag means). */
export const BEDROCK_MODEL = "zai.glm-5";
export const BEDROCK_REGION = "eu-north-1";

/** Every model with at least one offer. */
export const BEDROCK_MODELS: readonly string[] = [...new Set(BEDROCK_OFFERS.map((o) => o.model))];
/** Every Region with at least one offer (and a known area). */
export const BEDROCK_REGIONS: readonly string[] = [
  ...new Set(BEDROCK_OFFERS.map((o) => o.region).filter((r) => r in BEDROCK_REGION_AREA)),
];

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
