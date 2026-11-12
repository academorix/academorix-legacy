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
