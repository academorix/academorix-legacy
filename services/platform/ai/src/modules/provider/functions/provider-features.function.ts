import type { AiProviderId } from "./provider-policy.function";

/*
 * The capability matrix: what each provider path can do, enforced by the engine before any
 * provider is called and shown in Settings → AI. Pure.
 *
 *                 Claude API (Anthropic)   Amazon Bedrock (Mantle chat; Z.ai GLM-5 by default)
 *   text          yes                      yes
 *   tools         yes (client-side)        yes (client-side tool calling, model card)
 *   streaming     yes                      yes
 *   webSearch     yes (server tools)       no — no server-side tools on Bedrock for GLM-5
 *   vision        yes (keyframes, 0041)    yes — on the vision tier only (`ai.model.vision`, Kimi K2.5)
 *   promptCaching yes                      no — not applied (the cache markers are not sent)
 *   inferenceGeo  yes (`inference_geo`)    no — the region is the endpoint (`ai.bedrock.region`)
 *
 * Bedrock is held to the GLM-5 column whatever model id is configured: a Claude-on-Bedrock id set
 * later runs text, tools and streaming through the same Mantle path, and the rest stays off
 * until this matrix is widened on purpose. Source for GLM-5: the AWS model card
 * (docs.aws.amazon.com/bedrock/latest/userguide/model-card-zai-glm-5.html, read 2026-11-12).
 * Vision on Bedrock (Idris r2, ACA-2616): a call that carries an image runs on the vision tier,
 * whose allow-list holds only models whose model card takes images (Kimi K2.5, read 2026-11-28);
 * every other Bedrock model is text only and is never sent an image (image-input.ts, engine.ts).
 */

export const PROVIDER_FEATURES = [
  "text",
  "tools",
  "streaming",
  "webSearch",
  "vision",
  "promptCaching",
  "inferenceGeo",
] as const;
export type ProviderFeature = (typeof PROVIDER_FEATURES)[number];

export const CAPABILITY_MATRIX: Readonly<
  Record<AiProviderId, Readonly<Record<ProviderFeature, boolean>>>
> = {
  anthropic: {
    text: true,
    tools: true,
    streaming: true,
    webSearch: true,
    vision: true,
    promptCaching: true,
    inferenceGeo: true,
  },
  bedrock: {
    text: true,
    tools: true,
    streaming: true,
    webSearch: false,
    vision: true,
    promptCaching: false,
    inferenceGeo: false,
  },
};

export const supports = (p: AiProviderId, f: ProviderFeature): boolean => CAPABILITY_MATRIX[p][f];

/** The features a product may require of a call (`needs`); the rest are always there or silent. */
export const REQUIRABLE = ["webSearch", "vision"] as const;
export type RequirableFeature = (typeof REQUIRABLE)[number];

/** What the engine answers (failed_precondition) when the provider in effect can't do it. */
export const NOT_WITH_PROVIDER: Record<RequirableFeature, string> = {
  webSearch: "Web search is not available with this AI provider",
  vision: "Image understanding is not available with this AI provider",
};

/** A product's `needs` list: known features only, at most one of each; anything else is refused. */
export function parseNeeds(v: unknown): RequirableFeature[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > REQUIRABLE.length) throw new Error("unknown needs");
  const out = new Set<RequirableFeature>();
  for (const x of v) {
    if (!REQUIRABLE.includes(x as RequirableFeature)) throw new Error("unknown needs");
    out.add(x as RequirableFeature);
  }
  return [...out];
}

/** The first required feature the provider lacks, or null when it has them all. */
export function missingFeature(
  p: AiProviderId,
  needs: readonly RequirableFeature[],
): RequirableFeature | null {
  return needs.find((f) => !supports(p, f)) ?? null;
}

/** The notes Settings → AI shows for a provider (the features it lacks). */
export function featureNotes(p: AiProviderId): {
  webSearch: boolean;
  vision: boolean;
  promptCaching: boolean;
  inferenceGeo: boolean;
} {
  const m = CAPABILITY_MATRIX[p];
  return {
    webSearch: m.webSearch,
    vision: m.vision,
    promptCaching: m.promptCaching,
    inferenceGeo: m.inferenceGeo,
  };
}
