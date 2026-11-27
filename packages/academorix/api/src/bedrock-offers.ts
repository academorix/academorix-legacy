/*
 * The Amazon Bedrock allow-list (AI-D7, ACA-1383): ONE source for the server's model x Region
 * check (services/platform/ai/bedrock-policy.ts) and the operator flags' formats in flags.ts
 * (`ai.bedrock.model`, `ai.bedrock.smallModel` → `BEDROCK_MODEL_ID`; `ai.bedrock.region` → the
 * enum of `BEDROCK_REGIONS`). Adding an offer here widens both at once; nothing else lists them.
 *
 * Each entry is one model in one Region, processed In-Region (no geo or global inference
 * profile). An offer is added only when BOTH hold, read the same day:
 *   1. the AWS model card lists the model In-Region in that Region, and
 *   2. the AWS Price List (AmazonBedrock offer file for that Region) prices its standard
 *      on-demand input and output tokens on the `bedrock-mantle` endpoint,
 * and the server's price table in force prices it in that Region (services/platform/ai/prices.ts
 * `regional`; prices.test.ts proves every offer is priced).
 *
 * Read 2026-11-27 (model card https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-zai-glm-5.html;
 * price list publication 2026-11-25T18:40:41Z): Z.ai GLM-5 is In-Region and priced in eu-north-1,
 * us-east-1, us-east-2 and us-west-2. Not added: eu-central-1 and eu-west-1 (priced, but not
 * In-Region on the model card), eu-west-2 (In-Region on the card, but not a Region Academorix
 * uses), eu-west-3 and me-central-1 (neither).
 *
 * An offer only makes a Region ALLOWED; the Region in effect stays eu-north-1 in every
 * environment (flags.ts defaults). Pointing `ai.bedrock.region` at a US Region is a processing
 * location change: the public sub-processor text ("Amazon Bedrock, Stockholm") and the DPIA must
 * name it first, an owner step. Pure: no I/O.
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
  { model: "zai.glm-5", region: "us-east-1" },
  { model: "zai.glm-5", region: "us-east-2" },
  { model: "zai.glm-5", region: "us-west-2" },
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

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The pattern a Bedrock model flag must match: exactly one allow-listed model id (anchored,
 * literal). Used by `ai.bedrock.model` and `ai.bedrock.smallModel` in flags.ts.
 */
export const BEDROCK_MODEL_ID = `^(?:${BEDROCK_MODELS.map(escapeRegExp).join("|")})$`;
