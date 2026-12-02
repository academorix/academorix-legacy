/*
 * Model routing, the pure part (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md item 8; tiers since
 * ACA-2616). The ENGINE decides which model a call runs on, never the product:
 *
 *   Bedrock      a call that carries an image runs on the vision tier (`ai.model.vision`, Kimi K2.5,
 *                the only allow-listed model that reads images), whatever its capability or tier.
 *                Otherwise the capability's tier from `TIER_MAP` below (exact name or a parent:
 *                `season` covers `season.plan`), else the tier the product asked for ("small" or
 *                "fast" → fast, "deep" → deep), else main. The tier's model is the operator's
 *                `ai.model.<tier>` flag, checked against the tier's allow-list (bedrock-policy.ts).
 *   Claude API   the same `TIER_MAP` (owner decision, 2 Dec 2026, ACA-2554: the model map applies
 *                to both providers; the Claude API is the platform default and Bedrock its mapped
 *                fallback route), else the product's own tier. The Claude API has two models:
 *                fast → the small model `ai.anthropic.smallModel`; main and deep →
 *                `ai.anthropic.model` (there is no deep Claude API model).
 *
 * Deep and fast run only while the operator's `ai.routing.smallModel` flag is on; off, every text
 * call runs on the main model exactly as before (api.ts `routedModel`). The vision tier does not
 * follow that flag: an image is never sent to a text-only model (image-input.ts).
 */
import { MODEL_TIERS, type ModelTier, type TextModelTier } from "@academorix/api";
import type { AssistantQualityMode } from "@academorix/domain";

export { MODEL_TIERS, type ModelTier, type TextModelTier };

/**
 * Assistant quality as named modes (AI-L7, ACA-1515): the tier each mode runs on. A mode never
 * names a model: the tier's model is still the operator's `ai.model.<tier>` (Bedrock) or the Claude
 * API's main / small model, checked against the tier's allow-list. Smart asks for the deep tier,
 * which the Claude API does not have (`anthropicTierFor`: main there).
 */
export const QUALITY_MODE_TIER: Readonly<Record<AssistantQualityMode, TextModelTier>> = {
  fast: "fast",
  balanced: "main",
  smart: "deep",
};

/**
 * The capabilities a quality mode applies to: the Assistant's own answers. Side tasks of the same
 * question (the title, the help-or-records classifier) keep their own tier, and the web mode
 * (`assistant.web`) always runs on main (C13).
 */
export const QUALITY_MODE_CAPABILITIES: readonly string[] = ["assistant.chat"];

/** The tier a quality mode asks for on this capability; null when no mode applies to it. */
export function qualityModeTier(
  capability: string | null | undefined,
  mode: AssistantQualityMode | null | undefined,
): TextModelTier | null {
  if (!mode) return null;
  return QUALITY_MODE_CAPABILITIES.includes((capability ?? "").trim())
    ? QUALITY_MODE_TIER[mode]
    : null;
}

/**
 * Which tier each product capability runs on, on Bedrock (owner's final call, 28 Nov 2026):
 * multi-step planning (season plans, coach briefs, session and board plans, the academy structure,
 * the venue plan, agentic tool loops) → deep; the assistant chat, help, questions answered from
 * records and long-form writing → main; summaries, wording, labels, classification and short
 * translations → fast. EVERY capability the engine is called with has its own entry (routing.test.ts
 * proves it against the source), so no capability falls through to the product's hint. Longest
 * match wins.
 */
export const TIER_MAP: Readonly<Record<string, TextModelTier>> = {
  // deep: multi-step planning and agentic loops
  "coach.brief": "deep",
  "workflow.coach-brief": "deep",
  "studio.propose": "deep",
  "studio.session-draft": "deep",
  "onboarding.structure": "deep",
  "facilities.venue-draft": "deep",
  season: "deep",
  // main: the assistant chat, help, answers from records and long-form writing
  "assistant.chat": "main",
  "assistant.web": "main",
  "assistant.ask": "main",
  "public.help": "main",
  "public.help.docs": "main",
  "onboarding.guide": "main",
  "operator.assistant": "main",
  "workflow.term-report": "main",
  "website.section": "main",
  "website.translation": "main",
  "athlete.drill": "main",
  "family.billing": "main",
  // fast: summaries, wording, labels, classification, short translations
  "assistant.title": "fast",
  "assistant.classify": "fast",
  "family.translate": "fast",
  "family.thread-summary": "fast",
  "family.week": "fast",
  "workflow.family-weekly": "fast",
  "workflow.morning-brief": "fast",
  "coach.player-summary": "fast",
  "coach.session-notes": "fast",
  "coach.assessment-wording": "fast",
  // LV8 (ACA-1495): the Assistant words an off-peak price suggestion the server computed (one line, never a number).
  "facilities.price-suggestion": "fast",
  "athlete.progress": "fast",
  "athlete.wearables": "fast",
  "video.match-summary": "fast",
  "match.halftime-points": "fast",
  "match.report.coach": "fast",
  "match.report.guardian": "fast",
  "match.report.athlete": "fast",
  "match.report.owner": "fast",
  "stories.caption": "fast",
  "operator.ticket-triage": "fast",
  "operator.academy-health": "fast",
};

/** The tier a product asked for: "deep", "fast" (or the older "small"), anything else main. */
export const tierOf = (v: unknown): TextModelTier =>
  v === "deep" ? "deep" : v === "fast" || v === "small" ? "fast" : "main";

/** The `TIER_MAP` entry for a capability: exact, else the longest listed parent; null if none. */
export function mappedTier(capability: string | null | undefined): TextModelTier | null {
  let c = (capability ?? "").trim();
  while (c) {
    const t = TIER_MAP[c];
    if (t) return t;
    const dot = c.lastIndexOf(".");
    c = dot > 0 ? c.slice(0, dot) : "";
  }
  return null;
}

/** The capabilities of `list` that resolve through no `TIER_MAP` entry (the completeness check). */
export const capabilitiesWithoutTier = (list: readonly string[]): string[] =>
  [...new Set(list)].filter((c) => mappedTier(c) === null).sort();

/** A Bedrock text call's tier: the capability's mapped tier, else the product's own, else main. */
export const bedrockTierFor = (
  capability: string | null | undefined,
  asked: unknown,
): TextModelTier => mappedTier(capability) ?? tierOf(asked);

/**
 * A Bedrock call's tier, images included (M2, Idris r2): a call that carries an image runs on the
 * vision tier whatever its capability or the product's hint; any other call on its text tier.
 */
export const bedrockCallTier = (
  capability: string | null | undefined,
  asked: unknown,
  hasImages: boolean,
  /** The Assistant's quality mode (ACA-1515): on its capability it wins over the tier map. */
  mode: AssistantQualityMode | null = null,
): ModelTier =>
  hasImages ? "vision" : (qualityModeTier(capability, mode) ?? bedrockTierFor(capability, asked));

/** A Claude API call's tier from a tier name: fast stays fast; main and deep are main there. */
export const anthropicTierFor = (asked: unknown): TextModelTier =>
  tierOf(asked) === "fast" ? "fast" : "main";

/**
 * A Claude API call's tier (ACA-2554: the tier map applies to both providers): the Assistant's
 * quality mode on its capability (ACA-1515), else the capability's mapped tier (`TIER_MAP`, as on
 * Bedrock), else the product's own; deep (a planning capability, or Smart) is main there.
 */
export const anthropicCallTier = (
  capability: string | null | undefined,
  asked: unknown,
  mode: AssistantQualityMode | null = null,
): TextModelTier =>
  anthropicTierFor(qualityModeTier(capability, mode) ?? mappedTier(capability) ?? asked);

/** Lowercase letters, digits, dots, dashes, colons (Claude API model ids). */
const MODEL_ID = /^[a-z0-9][a-z0-9.:-]{2,99}$/;

/**
 * The Claude API model a call runs on. The fast tier with routing on and a valid small id → that
 * id; anything else → the main model (the tier actually used is returned for metering).
 */
export function pickAnthropicModel(o: {
  tier: ModelTier;
  routingOn: boolean;
  mainId: string;
  smallId: string;
}): { modelId: string; tier: ModelTier } {
  const small = o.smallId.trim();
  if (o.tier === "fast" && o.routingOn && MODEL_ID.test(small))
    return { modelId: small, tier: "fast" };
  return { modelId: o.mainId, tier: "main" };
}
