/*
 * The fast-tier candidates the eval runs (ACA-2642): every fast or small text model Amazon
 * Bedrock serves to eu-north-1 (Stockholm) today, In-Region or through the EU geo profile, read
 * from the AWS model cards and the AWS Price List on 2026-11-30. Pure data.
 *
 * Prices are integers, micro-US$ per million tokens (the convention of
 * services/platform/ai/src/modules/ai/functions/prices.function.ts: US$0.08 / MTok = 80_000), Standard on-demand, from the public
 * AWS Price List offer files for eu-north-1:
 *   AmazonBedrock                 publication 2026-11-29T01:48:22Z (usage types `EUN1-…`)
 *   AmazonBedrockFoundationModels publication 2026-11-23T09:58:41Z (Anthropic, AWS Marketplace)
 * https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/{offer}/current/eu-north-1/index.json
 *
 * `legal` is the legal-list check (CTO note): "listed" when the model's maker already appears in
 * the provider list (packages/academorix/api/src/core/platform/bedrock-offers.ts `BEDROCK_MODEL_INFO` /
 * `MODEL_TIER_PARKED`) or the sub-processor list (apps/academorix/docs/src/internal/policies/sub-processors.md: Amazon Web
 * Services, Anthropic); "new-maker" when it does not, which may need a DPA notice before any
 * production use. On Bedrock the processor is AWS either way (the maker never receives inputs:
 * https://docs.aws.amazon.com/bedrock/latest/userguide/data-protection.html).
 *
 * Nothing here changes production: the fast tier's allow-list and `ai.model.fast` stay as they
 * are. This catalogue only names what the eval may call.
 */

/** How the eval calls a model (the engine's two Bedrock adapters, bedrock-offers.ts). */
export type EvalAdapter = "mantle" | "converse";

/** One candidate. */
export interface EvalModel {
  /** The id exactly as the adapter's endpoint takes it (an `eu.` id is the EU geo profile). */
  id: string;
  label: string;
  maker: string;
  adapter: EvalAdapter;
  /** "in-region": processed in eu-north-1 only; "eu-profile": in an EU Region of the profile. */
  inference: "in-region" | "eu-profile";
  /** The Regions a request may be processed in (from the model card). */
  processedIn: string;
  /** micro-US$ per million input tokens, Standard, eu-north-1. */
  priceIn: number;
  /** micro-US$ per million output tokens (reasoning tokens included), Standard, eu-north-1. */
  priceOut: number;
  openWeights: boolean;
  /** Model card lifecycle on 2026-11-30, with the EOL date when one is set. */
  lifecycle: string;
  legal: "listed" | "new-maker";
  legalNote: string;
  /** In the default run (`--models` not given). */
  inDefaultRun: boolean;
  /** The AWS model card the id, Regions and lifecycle were read from. */
  source: string;
}

const CARD = "https://docs.aws.amazon.com/bedrock/latest/userguide/";
const EU_PROFILE_HAIKU = "Frankfurt, Stockholm, Milan, Spain, Ireland, Paris (EU geo profile)";
const EU_PROFILE_NOVA = "Frankfurt, Stockholm, Ireland, Paris (EU geo profile)";

/** Every candidate, the model in effect first. */
export const EVAL_MODELS: readonly EvalModel[] = [
  {
    id: "zai.glm-4.7-flash",
    label: "GLM-4.7 Flash (in effect)",
    maker: "Z.ai",
    adapter: "mantle",
    inference: "in-region",
    processedIn: "eu-north-1",
    priceIn: 80_000,
    priceOut: 480_000,
    openWeights: true,
    lifecycle: "Legacy, EOL 2027-03-30",
    legal: "listed",
    legalNote: "Z.ai is in the provider list (GLM-5, GLM-4.7 Flash run today).",
    inDefaultRun: true,
    source: `${CARD}model-card-zai-glm-4-7-flash.html`,
  },
  {
    id: "eu.anthropic.claude-haiku-5-5",
    label: "Claude Haiku 5.5",
    maker: "Anthropic",
    adapter: "converse",
    inference: "eu-profile",
    processedIn: EU_PROFILE_HAIKU,
    priceIn: 110_000,
    priceOut: 550_000,
    openWeights: false,
    lifecycle: "Active, EOL not before 2027-10-07",
    legal: "listed",
    legalNote:
      "Anthropic is a listed sub-processor (Claude API) and the parked fast model (MODEL_TIER_PARKED). Bedrock access is not granted on our account today (owner's note 28 Nov). The EU profile processes outside Stockholm: the sub-processor text names Stockholm, in-region only.",
    inDefaultRun: true,
    source: `${CARD}model-card-anthropic-claude-haiku-5-5.html`,
  },
  {
    id: "openai.gpt-oss-20b",
    label: "gpt-oss-20b",
    maker: "OpenAI (open weights)",
    adapter: "mantle",
    inference: "in-region",
    processedIn: "eu-north-1",
    priceIn: 70_000,
    priceOut: 300_000,
    openWeights: true,
    lifecycle: "Active",
    legal: "listed",
    legalNote: "OpenAI gpt-oss-20b is already on the fast tier's allow-list (no offer yet).",
    inDefaultRun: true,
    source: `${CARD}model-card-openai-gpt-oss-20b.html`,
  },
  {
    id: "openai.gpt-oss-120b",
    label: "gpt-oss-120b",
    maker: "OpenAI (open weights)",
    adapter: "mantle",
    inference: "in-region",
    processedIn: "eu-north-1",
    priceIn: 150_000,
    priceOut: 600_000,
    openWeights: true,
    lifecycle: "Active",
    legal: "listed",
    legalNote: "Same maker as gpt-oss-20b (provider list).",
    inDefaultRun: true,
    source: `${CARD}model-card-openai-gpt-oss-120b.html`,
  },
  {
    id: "qwen.qwen3-32b",
    label: "Qwen3 32B",
    maker: "Qwen (Alibaba Cloud)",
    adapter: "mantle",
    inference: "in-region",
    processedIn: "eu-north-1",
    priceIn: 150_000,
    priceOut: 600_000,
    openWeights: true,
    lifecycle: "Active",
    legal: "new-maker",
    legalNote:
      "Qwen / Alibaba Cloud is in neither the provider list nor the sub-processor list: a DPA notice may be needed before production (CTO note).",
    inDefaultRun: true,
    source: `${CARD}model-card-qwen-qwen3-32b.html`,
  },
  {
    id: "minimax.minimax-m2.5",
    label: "MiniMax M2.5 (fast fallback today)",
    maker: "MiniMax",
    adapter: "mantle",
    inference: "in-region",
    processedIn: "eu-north-1",
    priceIn: 360_000,
    priceOut: 1_440_000,
    openWeights: true,
    lifecycle: "Active",
    legal: "listed",
    legalNote: "MiniMax is in the provider list (fast-tier fallback).",
    inDefaultRun: true,
    source: `${CARD}model-card-minimax-minimax-m2-5.html`,
  },
  {
    id: "amazon.nova-lite-v1:0",
    label: "Amazon Nova Lite",
    maker: "Amazon",
    adapter: "converse",
    inference: "in-region",
    processedIn: "eu-north-1",
    priceIn: 65_000,
    priceOut: 260_000,
    openWeights: false,
    lifecycle: "Active",
    legal: "listed",
    legalNote: "Amazon Web Services is the listed Bedrock sub-processor.",
    inDefaultRun: true,
    source: `${CARD}model-card-amazon-nova-lite.html`,
  },
  {
    id: "eu.amazon.nova-micro-v1:0",
    label: "Amazon Nova Micro",
    maker: "Amazon",
    adapter: "converse",
    inference: "eu-profile",
    processedIn: EU_PROFILE_NOVA,
    priceIn: 38_000,
    priceOut: 152_000,
    openWeights: false,
    lifecycle: "Active",
    legal: "listed",
    legalNote:
      "Amazon Web Services is the listed Bedrock sub-processor. EU profile only in Stockholm (no In-Region): processing outside Stockholm.",
    inDefaultRun: true,
    source: `${CARD}model-card-amazon-nova-micro.html`,
  },
  {
    id: "eu.amazon.nova-2-lite-v1:0",
    label: "Amazon Nova 2 Lite",
    maker: "Amazon",
    adapter: "converse",
    inference: "eu-profile",
    processedIn: EU_PROFILE_HAIKU,
    priceIn: 363_000,
    priceOut: 2_992_000,
    openWeights: false,
    lifecycle: "Active",
    legal: "listed",
    legalNote:
      "Amazon Web Services is the listed Bedrock sub-processor. EU profile only in Stockholm: processing outside Stockholm. Priced above the fast tier; opt-in only.",
    inDefaultRun: false,
    source: `${CARD}model-card-amazon-nova-2-lite.html`,
  },
];

/** The one Region the eval calls (the Region in effect for every environment). */
export const EVAL_REGION = "eu-north-1";

/** The models a run uses: the named ones (unknown ids refused), else the default set. */
export function pickModels(ids: readonly string[] | null): {
  models: EvalModel[];
  unknown: string[];
} {
  if (!ids || ids.length === 0)
    return { models: EVAL_MODELS.filter((m) => m.inDefaultRun), unknown: [] };
  const unknown = ids.filter((id) => !EVAL_MODELS.some((m) => m.id === id));
  return { models: EVAL_MODELS.filter((m) => ids.includes(m.id)), unknown };
}

/** micro-US$ for a token count at a micro-US$-per-million price (rounded up, whole micro-US$). */
export const microUsd = (tokens: number, pricePerMillion: number): number =>
  Math.ceil((tokens * pricePerMillion) / 1_000_000);
