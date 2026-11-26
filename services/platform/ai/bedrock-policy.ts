/*
 * Amazon Bedrock, locked (owner decision 2026-11-12): Academorix runs exactly ONE Bedrock model,
 * Z.ai GLM-5 (`zai.glm-5`), in exactly ONE Region, eu-north-1 (Stockholm), through the Chat
 * Completions API on the `bedrock-mantle` endpoint (since 26 Nov 2026; the Converse API on
 * `bedrock-runtime` answers "Operation not allowed" for our account, engine.ts). GLM-5 is In-Region
 * only on both endpoints (no geo or global inference profile), so every Bedrock request is
 * processed in Stockholm. Source: the AWS model card,
 * https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-zai-glm-5.html (read 2026-11-12).
 *
 * The operator flags `ai.bedrock.model`, `ai.bedrock.smallModel` and `ai.bedrock.region` stay
 * readable per call, but only these values pass: an empty value means the locked default, and
 * anything else is REFUSED (the call answers failed_precondition before a provider is contacted),
 * never silently replaced. The small tier on Bedrock is GLM-5 itself. Pure.
 */

export const BEDROCK_MODEL = "zai.glm-5";
export const BEDROCK_MODELS: readonly string[] = [BEDROCK_MODEL];

export const BEDROCK_REGION = "eu-north-1";
export const BEDROCK_REGIONS: readonly string[] = [BEDROCK_REGION];

/** The model a Bedrock flag names: empty → GLM-5; on the allow-list → it; anything else → null. */
export function bedrockModelFrom(value: string | null | undefined): string | null {
  const v = (value ?? "").trim();
  if (!v) return BEDROCK_MODEL;
  return BEDROCK_MODELS.includes(v) ? v : null;
}

/** The Region `ai.bedrock.region` names: empty → eu-north-1; allowed → it; anything else → null. */
export function bedrockRegionFrom(value: string | null | undefined): string | null {
  const v = (value ?? "").trim();
  if (!v) return BEDROCK_REGION;
  return BEDROCK_REGIONS.includes(v) ? v : null;
}

export const bedrockModelRefused = (value: string) =>
  `Bedrock model ${value.slice(0, 100)} is not allowed: Academorix AI runs ${BEDROCK_MODEL} only`;

export const bedrockRegionRefused = (value: string) =>
  `Bedrock Region ${value.slice(0, 40)} is not allowed: Academorix AI runs in ${BEDROCK_REGION} only`;
