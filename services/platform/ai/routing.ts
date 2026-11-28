/*
 * Model routing, the pure part (docs/plans/ai-assistant-phases-2026-11-11.md item 8; tiers since
 * ACA-2616). The ENGINE decides which model a call runs on, never the product:
 *
 *   Bedrock      the capability's tier from `TIER_MAP` below (exact name or a parent: `coach`
 *                covers `coach.brief`), else the tier the product asked for ("small" or "fast"
 *                → fast, "deep" → deep), else main. The tier's model is the operator's
 *                `ai.model.<tier>` flag, checked against the tier's allow-list (bedrock-policy.ts).
 *   Claude API   today's behaviour, unchanged: the product's own tier ("small" → the small model
 *                `ai.anthropic.smallModel`), everything else on `ai.anthropic.model`. The map is
 *                not applied there (moving Claude API calls to Haiku is an owner decision).
 *
 * Deep and fast run only while the operator's `ai.routing.smallModel` flag is on; off, every call
 * runs on the main model exactly as before (api.ts `routedModel`).
 */
import { MODEL_TIERS, type ModelTier } from "@academorix/api";

export { MODEL_TIERS, type ModelTier };

/**
 * Which tier each product capability runs on, on Bedrock (owner's final call, 28 Nov 2026):
 * multi-step planning (season plans, coach briefs, session and board plans, the academy structure,
 * agentic tool loops) → deep; the assistant chat and help → main; summaries, labels, classification
 * and short translations → fast. A capability not listed, and not under a listed parent, runs on
 * the tier the product asked for (main by default). Longest match wins.
 */
export const TIER_MAP: Readonly<Record<string, ModelTier>> = {
  // deep: multi-step planning and agentic loops
  "coach.brief": "deep",
  "workflow.coach-brief": "deep",
  "studio.propose": "deep",
  "studio.session-draft": "deep",
  "onboarding.structure": "deep",
  season: "deep",
  // main: the assistant chat, help and long-form writing
  "assistant.chat": "main",
  "assistant.web": "main",
  "assistant.ask": "main",
  "public.help": "main",
  "onboarding.guide": "main",
  "operator.assistant": "main",
  "workflow.term-report": "main",
  "website.section": "main",
  "website.translation": "main",
  // fast: summaries, labels, classification, short translations
  "assistant.title": "fast",
  "assistant.classify": "fast",
  "family.translate": "fast",
  "family.thread-summary": "fast",
  "family.week": "fast",
  "workflow.family-weekly": "fast",
  "coach.player-summary": "fast",
  "video.match-summary": "fast",
  "match.halftime-points": "fast",
  "stories.caption": "fast",
  "operator.ticket-triage": "fast",
};

/** The tier a product asked for: "deep", "fast" (or the older "small"), anything else main. */
export const tierOf = (v: unknown): ModelTier =>
  v === "deep" ? "deep" : v === "fast" || v === "small" ? "fast" : "main";

/** The `TIER_MAP` entry for a capability: exact, else the longest listed parent; null if none. */
export function mappedTier(capability: string | null | undefined): ModelTier | null {
  let c = (capability ?? "").trim();
  while (c) {
    const t = TIER_MAP[c];
    if (t) return t;
    const dot = c.lastIndexOf(".");
    c = dot > 0 ? c.slice(0, dot) : "";
  }
  return null;
}

/** A Bedrock call's tier: the capability's mapped tier, else the product's own, else main. */
export const bedrockTierFor = (capability: string | null | undefined, asked: unknown): ModelTier =>
  mappedTier(capability) ?? tierOf(asked);

/** A Claude API call's tier: the product's own (main or fast; there is no deep Claude API model). */
export const anthropicTierFor = (asked: unknown): ModelTier =>
  tierOf(asked) === "fast" ? "fast" : "main";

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
