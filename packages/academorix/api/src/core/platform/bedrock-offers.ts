/*
 * The Amazon Bedrock allow-list (AI-D7, ACA-1383) and the model tiers (ACA-2616): ONE source for
 * the server's model x Region check (services/platform/ai/src/modules/ai/functions/bedrock-policy.function.ts), the tier allow-lists
 * the engine checks on every call, and the operator flags' formats in flags.ts (`ai.model.deep`,
 * `ai.model.main`, `ai.model.fast`, `ai.model.vision` → the enum of each tier's allow-list;
 * `ai.bedrock.region` → the enum of `BEDROCK_REGIONS`). Adding an offer or a tier entry here widens the door and the server
 * at once; nothing else lists them. Pure data and pure functions: no I/O.
 *
 * Each offer is one model in one Region. An offer is added only when BOTH hold, read the same day:
 *   1. the AWS model card lists the model in that Region (In-Region; an inference profile is a
 *      separate, explicit `inference` value, see `BedrockOffer`), and
 *   2. AWS prices its standard on-demand input and output tokens in that Region (the Amazon Bedrock
 *      pricing page or the AWS Price List offer file for the Region),
 * and the server's price table in force prices it in that Region (services/platform/ai/src/modules/ai/functions/prices.function.ts
 * `regional`; prices.test.ts proves every offer is priced). A model with no confirmed price has no
 * offer, so it can never run or be chosen.
 *
 * Read 2026-11-27 (model card https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-zai-glm-5.html;
 * price list publication 2026-11-25T18:40:41Z): Z.ai GLM-5 is In-Region and priced in eu-north-1,
 * us-east-1, us-east-2 and us-west-2. Not added: eu-central-1 and eu-west-1 (priced, but not
 * In-Region on the model card), eu-west-2 (In-Region on the card, but not a Region Academorix
 * uses), eu-west-3 and me-central-1 (neither).
 *
 * Read 2026-11-28 (owner's final call on ACA-2616: the five models the owner tested in the Bedrock
 * Workbench), model cards for the ids and Regions, https://aws.amazon.com/bedrock/pricing/ for the
 * Stockholm prices (Standard, on-demand):
 *   - Moonshot AI Kimi K2.5 `moonshotai.kimi-k2.5`, In-Region in eu-north-1, priced there;
 *   - Z.ai GLM-4.7 Flash `zai.glm-4.7-flash`, In-Region in eu-north-1, priced there (lifecycle
 *     "Legacy" on its card, EOL 2027-03-30: `eol` below, Ops warns from 2027-01-29);
 *   - MiniMax M2.5 `minimax.minimax-m2.5`, In-Region in eu-north-1, priced there;
 *   - OpenAI gpt-oss-20b, Mantle id `openai.gpt-oss-20b` (bedrock-runtime's is
 *     `openai.gpt-oss-20b-1:0`): In-Region in eu-north-1 on its card, but NO Stockholm price on the
 *     pricing page that day, so it has no offer yet. It stays on the fast tier's allow-list (the
 *     owner's call) and the Ops selector shows it as not available until an offer is added with its
 *     price (owner step: read the eu-north-1 AmazonBedrock Price List offer file).
 *
 * An offer only makes a Region ALLOWED; the Region in effect stays eu-north-1 in every
 * environment (flags.ts defaults). Pointing `ai.bedrock.region` at a US Region is a processing
 * location change: the public sub-processor text ("Amazon Bedrock, Stockholm") and the DPIA must
 * name it first, an owner step.
 *
 * Read 2026-11-28 (Idris r2: input modalities, the "Input Modalities" table of each model card in
 * `BEDROCK_MODEL_INFO`): Kimi K2.5 takes text and images (max image payload 3 MB); GLM-5, GLM-4.7
 * Flash, MiniMax M2.5 and gpt-oss-20b take text only. None takes audio, speech or video, and no
 * Bedrock video or audio model is used in this build.
 *
 * Not added (research note, model cards read 2026-11-28; nothing here changes): Kimi K3
 * (`moonshotai.kimi-k3`) and Kimi K3.1 Pro - Highspeed (`moonshotai.kimi-k3.1`) take text and
 * images but run on `bedrock-runtime` only (no Mantle) and in eu-north-1 only through the GLOBAL
 * cross-Region profile (no In-Region, no EU geo profile); GLM-5.3 (`zai.glm-5.3`, text only,
 * eligible customers only) is cross-Region only (US geo or global profile), with no In-Region or EU
 * geo option. A global profile is never an offer, so none of the three can be one in eu-north-1.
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

/**
 * How the engine talks to a Bedrock model (services/platform/ai/src/modules/ai/functions/engine.function.ts picks the SDK by this):
 *   mantle    the OpenAI-compatible Chat Completions API on `bedrock-mantle.{region}.api.aws/v1`
 *             (`@ai-sdk/amazon-bedrock/mantle`), the Bedrock API key as the bearer token. Every
 *             model offered today.
 *   converse  the Converse API on `bedrock-runtime.{region}.amazonaws.com`
 *             (`@ai-sdk/amazon-bedrock`), same key. Anthropic's Claude models need it in the EU:
 *             Mantle serves Claude 5.5 In-Region only outside the EU and has no geo profiles.
 */
export const BEDROCK_ADAPTERS = ["mantle", "converse"] as const;
export type BedrockAdapter = (typeof BEDROCK_ADAPTERS)[number];

/**
 * What a model takes in. Only text and images exist in this build: no Bedrock video or audio
 * (Idris r2 addendum). Amazon Nova through its EU inference profiles (Converse + IAM) is recorded as
 * a later option for video and audio behind an owner IAM decision (apps/academorix/docs/src/internal/standards/AI.md), never here.
 */
export type BedrockModality = "text" | "image";

/** One Bedrock model the engine knows how to call. */
export interface BedrockModelInfo {
  /** The model id exactly as its adapter's endpoint takes it (and as `ai_usage.model` stores it). */
  id: string;
  /** What Ops shows. */
  label: string;
  adapter: BedrockAdapter;
  /**
   * What the model takes in, from the "Input Modalities" table of its AWS model card (`source`,
   * read 2026-11-28). A model without "image" here is never sent an image (image-input.ts).
   */
  input: readonly BedrockModality[];
  /** The AWS model card the id and the input modalities were read from. */
  source: string;
  /**
   * The model's end of life on Bedrock (ISO date, UTC), from its model card's lifecycle, with where
   * and when it was read. Ops warns from `EOL_WARNING_DAYS` before it wherever the model runs a
   * tier (`bedrockModelEolWarning`). Absent: no end of life announced.
   */
  eol?: { date: string; note: string };
}

/** Every Bedrock model the engine can call (an offer is still needed to run it anywhere). */
export const BEDROCK_MODEL_INFO: readonly BedrockModelInfo[] = [
  {
    id: "moonshotai.kimi-k2.5",
    label: "Kimi K2.5 (Moonshot AI)",
    adapter: "mantle",
    // Model card: Input Modalities Text + Image (max image payload 3 MB); no Audio, Speech, Video.
    input: ["text", "image"],
    source:
      "https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-moonshot-ai-kimi-k2-5.html",
  },
  {
    id: "zai.glm-5",
    label: "GLM-5 (Z.ai)",
    adapter: "mantle",
    // Model card: Input Modalities Text only.
    input: ["text"],
    source: "https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-zai-glm-5.html",
  },
  {
    id: "minimax.minimax-m2.5",
    label: "MiniMax M2.5",
    adapter: "mantle",
    // Model card: Input Modalities Text only.
    input: ["text"],
    source:
      "https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-minimax-minimax-m2-5.html",
  },
  {
    id: "zai.glm-4.7-flash",
    label: "GLM-4.7 Flash (Z.ai)",
    adapter: "mantle",
    // Model card: Input Modalities Text only.
    input: ["text"],
    source:
      "https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-zai-glm-4-7-flash.html",
    eol: {
      date: "2027-03-30",
      note: "model card lifecycle: Legacy, end of life 2027-03-30 (read 2026-11-28, ACA-2616)",
    },
  },
  {
    id: "openai.gpt-oss-20b",
    label: "gpt-oss-20b (OpenAI, open weights)",
    adapter: "mantle",
    // Model card: Input Modalities Text only.
    input: ["text"],
    source:
      "https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-openai-gpt-oss-20b.html",
  },
];

export interface BedrockOffer {
  /** The Bedrock model id, exactly as its adapter's endpoint takes it. */
  model: string;
  /** The Region the request is sent to. */
  region: string;
  /**
   * Where the request is processed: "in-region" (the default, every offer today) or "eu-profile"
   * (an EU geo inference profile: the request may run in any EU Region of the profile, never
   * outside the EU). A global profile is never an offer.
   */
  inference?: "in-region" | "eu-profile";
}

/** The allow-list: one entry per model per Region. */
export const BEDROCK_OFFERS: readonly BedrockOffer[] = [
  { model: "zai.glm-5", region: "eu-north-1" },
  { model: "zai.glm-5", region: "us-east-1" },
  { model: "zai.glm-5", region: "us-east-2" },
  { model: "zai.glm-5", region: "us-west-2" },
  { model: "moonshotai.kimi-k2.5", region: "eu-north-1" },
  { model: "zai.glm-4.7-flash", region: "eu-north-1" },
  { model: "minimax.minimax-m2.5", region: "eu-north-1" },
];

/** The default model and Region (what an empty main-tier flag means). */
export const BEDROCK_MODEL = "zai.glm-5";
export const BEDROCK_REGION = "eu-north-1";

/** Every model with at least one offer. */
export const BEDROCK_MODELS: readonly string[] = [...new Set(BEDROCK_OFFERS.map((o) => o.model))];
/** Every Region with at least one offer (and a known area). */
export const BEDROCK_REGIONS: readonly string[] = [
  ...new Set(BEDROCK_OFFERS.map((o) => o.region).filter((r) => r in BEDROCK_REGION_AREA)),
];

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The pattern of exactly one offered model id (anchored, literal). */
export const BEDROCK_MODEL_ID = `^(?:${BEDROCK_MODELS.map(escapeRegExp).join("|")})$`;

// --- Model tiers (ACA-2616) ----------------------------------------------------------------------

/**
 * The model tiers. Three text tiers, by the class of model they need: `deep` (Opus-class:
 * multi-step planning, agentic tool loops), `main` (Sonnet-class: the assistant chat and help),
 * `fast` (Haiku-class: summaries, labels, classification, short translations). Which capability
 * runs on which text tier is code (services/platform/ai/src/modules/ai/functions/routing.function.ts `TIER_MAP`). The fourth tier,
 * `vision` (Idris r2), is picked by the request, never by the map: a call that carries an image
 * runs on it, whatever its capability. Which model each tier runs is the operator's flag below,
 * checked against the tier's allow-list on every call.
 */
export type ModelTier = "deep" | "main" | "fast" | "vision"; // written out: it travels on the wire
/** The tiers a capability can be mapped to (every tier but vision). */
export type TextModelTier = "deep" | "main" | "fast";
export const MODEL_TIERS: readonly ModelTier[] = ["deep", "main", "fast", "vision"];
export const TEXT_MODEL_TIERS: readonly TextModelTier[] = ["deep", "main", "fast"];

/** The global flag that holds each tier's model id (Ops → Flags → AI model tiers). */
export const MODEL_TIER_FLAG = {
  deep: "ai.model.deep",
  main: "ai.model.main",
  fast: "ai.model.fast",
  vision: "ai.model.vision",
} as const satisfies Record<ModelTier, string>;

/**
 * The models each tier may run (owner's final call, 28 Nov 2026; vision: Idris r2), most preferred
 * first. The vision tier lists only models whose model card takes images (`input` above): today
 * Kimi K2.5 alone.
 */
export const MODEL_TIER_ALLOW: Readonly<Record<ModelTier, readonly string[]>> = {
  deep: ["moonshotai.kimi-k2.5", "zai.glm-5"],
  main: ["zai.glm-5", "minimax.minimax-m2.5", "moonshotai.kimi-k2.5"],
  fast: ["zai.glm-4.7-flash", "minimax.minimax-m2.5", "openai.gpt-oss-20b"],
  vision: ["moonshotai.kimi-k2.5"],
};

/** What an empty tier flag means. */
export const MODEL_TIER_DEFAULT: Readonly<Record<ModelTier, string>> = {
  deep: "moonshotai.kimi-k2.5",
  main: "zai.glm-5",
  fast: "zai.glm-4.7-flash",
  vision: "moonshotai.kimi-k2.5",
};

/**
 * The one model a tier's call moves to when its model is throttled (429) or fails on Bedrock's
 * side (timeout, overload, 5xx), always inside the same tier's allow-list. The owner set the three
 * defaults' fallbacks (fast: MiniMax M2.5 since ACA-2616 r3, as gpt-oss-20b has no offer yet and
 * stays greyed out on Ops); the rest follow the same rule (the tier's next model, never one off its
 * list). A fallback runs only if it is offered (so priced) in the Region in effect.
 */
export const MODEL_TIER_FALLBACK: Readonly<Record<ModelTier, Readonly<Record<string, string>>>> = {
  deep: { "moonshotai.kimi-k2.5": "zai.glm-5", "zai.glm-5": "moonshotai.kimi-k2.5" },
  main: {
    "zai.glm-5": "minimax.minimax-m2.5",
    "minimax.minimax-m2.5": "zai.glm-5",
    "moonshotai.kimi-k2.5": "zai.glm-5",
  },
  fast: {
    "zai.glm-4.7-flash": "minimax.minimax-m2.5",
    "minimax.minimax-m2.5": "zai.glm-4.7-flash",
    "openai.gpt-oss-20b": "zai.glm-4.7-flash",
  },
  // No same-tier fallback: the vision tier has one model. Its fallback is `VISION_TEXT_FALLBACK`.
  vision: {},
};

/**
 * Where a vision call goes when its model is throttled (429) or fails on Bedrock's side (timeout,
 * overload, 5xx) (Idris r2 addendum): GLM-5 answers WITHOUT the image (it takes text only), and the
 * answer carries the `ai_image_not_read` notice so the person sees that the image was not read.
 * Same provider and Region; it runs only if offered (so priced) there.
 */
export const VISION_TEXT_FALLBACK = "zai.glm-5";

/**
 * Parked (not granted by AWS on our account, owner's note 28 Nov 2026): Anthropic's Claude 5.5 on
 * Bedrock, one per tier, through the EU geo profile on `bedrock-runtime` (the `converse` adapter).
 * Nothing here runs: these ids are on no allow-list and have no offer. Turning one on needs no
 * redesign, only data: add its `BEDROCK_MODEL_INFO` entry (adapter "converse"), an offer with
 * `inference: "eu-profile"` in the Region in effect, its price in a new price table, and the id on
 * its tier's allow-list (plus the processor named in the legal text and the DPIA first).
 * Ids from the AWS model cards (model-card-anthropic-claude-{opus,sonnet,haiku}-5-5.html).
 */
export const MODEL_TIER_PARKED: Readonly<Record<ModelTier, string>> = {
  deep: "eu.anthropic.claude-opus-5-5",
  main: "eu.anthropic.claude-sonnet-5-5",
  fast: "eu.anthropic.claude-haiku-5-5",
  // Claude Sonnet 5.5 takes images (its model card), so it is the parked vision model too.
  vision: "eu.anthropic.claude-sonnet-5-5",
};

/** A tier's model as the flag names it: empty → the tier's default; allowed → it; else → null. */
export function tierModelFrom(tier: ModelTier, value: string | null | undefined): string | null {
  const v = (value ?? "").trim();
  if (!v) return MODEL_TIER_DEFAULT[tier];
  return MODEL_TIER_ALLOW[tier].includes(v) ? v : null;
}

/** Whether `model` is offered in `region` (the allow-list above). */
export const bedrockOfferedIn = (model: string, region: string): boolean =>
  BEDROCK_OFFERS.some((o) => o.model === model && o.region === region);

/** The adapter a Bedrock model needs (an unknown id reads as Mantle, the only one offered). */
export const bedrockAdapterOf = (model: string): BedrockAdapter =>
  BEDROCK_MODEL_INFO.find((m) => m.id === model)?.adapter ?? "mantle";

/**
 * Whether a Bedrock model takes images (its model card's input modalities, `BEDROCK_MODEL_INFO`).
 * An id not in the catalogue reads as text only: an image is never sent to a model not known to
 * read it.
 */
export const bedrockTakesImages = (model: string): boolean =>
  BEDROCK_MODEL_INFO.find((m) => m.id === model)?.input.includes("image") ?? false;

/** How long before a model's end of life Ops starts warning (ACA-2616 r3: 60 days). */
export const EOL_WARNING_DAYS = 60;

const DAY_MS = 86_400_000;

/**
 * The end-of-life warning for a model at `now`, or null: from `EOL_WARNING_DAYS` before its `eol`
 * date (GLM-4.7 Flash, EOL 2027-03-30: from 2027-01-29) and after it, date-driven from the
 * catalogue above. `daysLeft` is 0 on and after the day itself. Null for a model with no end of
 * life or an id not in the catalogue.
 */
export function bedrockModelEolWarning(
  model: string,
  now: Date,
): { eol: string; daysLeft: number } | null {
  const eol = BEDROCK_MODEL_INFO.find((m) => m.id === model)?.eol;
  if (!eol) return null;
  const end = Date.parse(`${eol.date}T00:00:00Z`);
  if (Number.isNaN(end)) return null;
  const left = end - now.getTime();
  if (left > EOL_WARNING_DAYS * DAY_MS) return null;
  return { eol: eol.date, daysLeft: Math.max(0, Math.ceil(left / DAY_MS)) };
}

/** One tier whose model in effect is near or past its end of life (what Ops warns about). */
export interface TierEolWarning {
  tier: ModelTier;
  model: string;
  eol: string;
  daysLeft: number;
}

/**
 * The end-of-life warnings for the models in effect, one per tier that runs such a model (Ops →
 * Flags → AI model tiers shows each beside its tier), in tier order. Empty when none.
 */
export function tierEolWarnings(
  models: Readonly<Record<ModelTier, string>>,
  now: Date,
): TierEolWarning[] {
  return MODEL_TIERS.flatMap((tier) => {
    const w = bedrockModelEolWarning(models[tier], now);
    return w ? [{ tier, model: models[tier], ...w }] : [];
  });
}

/** What Ops shows for a model id (the id itself when it is not in the catalogue). */
export const bedrockModelLabel = (model: string): string =>
  BEDROCK_MODEL_INFO.find((m) => m.id === model)?.label ?? model;
