/*
 * Model routing (docs/plans/ai-assistant-phases-2026-11-11.md item 8), the pure part. A product
 * asks for a tier ("main", the default, or "small" for short tasks: a conversation title, a
 * classification, a short draft); the ENGINE decides which model that is. The small tier is used
 * only while the operator's `ai.routing.smallModel` flag is on and a small model id is set for
 * the provider (`ai.anthropic.smallModel` / `ai.bedrock.smallModel`); otherwise every call runs
 * on the main model exactly as before, so a product sending `tier: "small"` changes nothing until
 * an operator turns routing on.
 */

export const MODEL_TIERS = ["main", "small"] as const;
export type ModelTier = (typeof MODEL_TIERS)[number];

/** The tier a product asked for: "small" only when it says so exactly; anything else is main. */
export const tierOf = (v: unknown): ModelTier => (v === "small" ? "small" : "main");

/** The flag that holds a provider's small model id. */
export const smallModelFlag = (p: "anthropic" | "bedrock") =>
  p === "bedrock" ? "ai.bedrock.smallModel" : "ai.anthropic.smallModel";

/** Lowercase letters, digits, dots, dashes, colons (Claude API and Bedrock profile ids). */
const MODEL_ID = /^[a-z0-9][a-z0-9.:-]{2,99}$/;

/**
 * The model a call runs on. `small` with routing on and a valid small id → that id; anything
 * else → the main model (the tier actually used is returned for metering and the audit).
 */
export function pickModel(o: {
  tier: ModelTier;
  routingOn: boolean;
  mainId: string;
  smallId: string;
}): { modelId: string; tier: ModelTier } {
  const small = o.smallId.trim();
  if (o.tier === "small" && o.routingOn && MODEL_ID.test(small))
    return { modelId: small, tier: "small" };
  return { modelId: o.mainId, tier: "main" };
}
