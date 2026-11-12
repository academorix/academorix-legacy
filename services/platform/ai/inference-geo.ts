/*
 * Where the Claude API runs inference (`inference_geo`, Anthropic data residency). Owner decision
 * 2026-11-11: Academorix is UAE-based and the US is the accepted location outside the UAE, so
 * inference is pinned to "us" (priced at 1.1x the standard rate). The Claude API offers only
 * "us" and "global" ("global" may run in any geography). Operator flag `ai.anthropic.inferenceGeo`;
 * anything other than "global" means "us". Pure, tested on its own.
 */
export type InferenceGeo = "us" | "global";

export const DEFAULT_INFERENCE_GEO: InferenceGeo = "us";

/**
 * "global" only when the operator set it AND acknowledged the revised assessment
 * (`ai.anthropic.globalAssessed`, read from the flag store); anything else is "us".
 */
export function inferenceGeoFrom(
  value: string | null | undefined,
  globalAssessed = false,
): InferenceGeo {
  return globalAssessed && (value ?? "").trim() === "global" ? "global" : DEFAULT_INFERENCE_GEO;
}
