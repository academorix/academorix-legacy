/*
 * Provider failures that retrying won't fix, classified by HTTP status and the provider's error
 * type only (never its message text, never a key): the key was rejected, there is no credit /
 * a billing problem, or this account can't use this model. Users get one stable code and
 * message for all three (the apps show a localised "AI isn't available right now"); Settings →
 * AI and the operator's model check say which it is. Pure, tested on its own.
 */
export const AI_MODEL_UNAVAILABLE = "AI model not available";
/** The model declined the request (stop_reason "refusal"); never shown as an empty answer. */
export const AI_REFUSED = "AI declined this request";

export type ProviderFailureKind = "key_rejected" | "no_credit" | "model_unavailable" | "other";

/*
 * Why a provider answered 400, as one of OUR fixed codes (never the provider's text). Both
 * providers put account problems behind a plain 400: the Claude API answers an empty credit
 * balance and a reached organisation / workspace spend limit with 400 `invalid_request_error`
 * (platform.claude.com/docs/en/api/errors, "400"), and Bedrock answers a model or account it
 * won't serve with 400 `ValidationException`. The status and type alone can't tell those from a
 * malformed request, so the log carries this code: the message is matched here and dropped.
 */
export const PROVIDER_FAILURE_REASONS = [
  "credit_balance_low",
  "spend_limit_reached",
  "inference_geo_rejected",
  "fallbacks_rejected",
  "beta_header_rejected",
  "model_id_invalid",
  "needs_inference_profile",
  "operation_not_allowed",
  "api_key_format",
  "max_tokens_rejected",
  "request_malformed",
  "unrecognised",
] as const;
export type ProviderFailureReason = (typeof PROVIDER_FAILURE_REASONS)[number];

const REASON_PATTERNS: readonly [RegExp, ProviderFailureReason][] = [
  [/credit balance is too low/i, "credit_balance_low"],
  [/(?:spend|usage) limit|specified api usage limits/i, "spend_limit_reached"],
  [/inference_geo|inference geo/i, "inference_geo_rejected"],
  [/fallbacks?\b/i, "fallbacks_rejected"],
  [/anthropic-beta/i, "beta_header_rejected"],
  [/model identifier is invalid|invalid model|model:/i, "model_id_invalid"],
  [/on-demand throughput|inference profile/i, "needs_inference_profile"],
  [/operation not allowed/i, "operation_not_allowed"],
  [/api key format|bearer token/i, "api_key_format"],
  [/max_tokens|maxtokens|maximum tokens/i, "max_tokens_rejected"],
  [/messages|system|content|malformed|validation error|extra inputs/i, "request_malformed"],
];

/** Our fixed code for a provider failure's message; "unrecognised" when nothing matches. */
export function providerFailureReason(f: { message?: string }): ProviderFailureReason {
  const m = f.message ?? "";
  for (const [re, reason] of REASON_PATTERNS) if (re.test(m)) return reason;
  return "unrecognised";
}

export function classifyProviderFailure(f: {
  status: number;
  type?: string | null;
  message?: string;
}): ProviderFailureKind {
  const type = f.type ?? "";
  if (f.status === 401 || type === "authentication_error") return "key_rejected";
  if (f.status === 402 || type === "billing_error") return "no_credit";
  if (
    f.status === 403 ||
    f.status === 404 ||
    type === "permission_error" ||
    type === "not_found_error"
  )
    return "model_unavailable";
  // Bedrock answers AccessDenied in the body (kept for the operator-only Bedrock path).
  if (/AccessDeniedException|ResourceNotFoundException/.test(f.message ?? ""))
    return "model_unavailable";
  // A 400 that is really the account (no credit, a spend limit, a model it can't use): a lasting
  // state Settings → AI names, not a "try again" failure.
  if (f.status === 400) {
    const reason = providerFailureReason(f);
    if (reason === "credit_balance_low" || reason === "spend_limit_reached") return "no_credit";
    if (
      reason === "model_id_invalid" ||
      reason === "needs_inference_profile" ||
      reason === "operation_not_allowed"
    )
      return "model_unavailable";
    if (reason === "api_key_format") return "key_rejected";
  }
  return "other";
}

/** What Settings → AI shows for a provider whose secret is set. */
export type ModelStatus = "callable" | "not_callable" | "key_rejected" | "no_credit" | "unknown";

/** The status a failure kind leaves behind (null: not a lasting state, e.g. rate limit). */
export function statusAfter(
  kind: ProviderFailureKind,
): Exclude<ModelStatus, "callable" | "unknown"> | null {
  if (kind === "key_rejected") return "key_rejected";
  if (kind === "no_credit") return "no_credit";
  if (kind === "model_unavailable") return "not_callable";
  return null;
}
