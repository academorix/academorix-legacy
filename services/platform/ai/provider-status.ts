/*
 * Provider failures that mean "this account can't use this model" (AccessDenied, model not
 * found / not served / invalid id). They are answered with one stable code and message, so the
 * apps show a localised "AI isn't available right now", never the provider's raw text; the log
 * keeps the detail (provider, model, status, redacted message). Pure, tested on its own.
 */
export const AI_MODEL_UNAVAILABLE = "AI model not available";

export type ProviderFailureKind = "model_unavailable" | "other";

const MODEL_UNAVAILABLE_RE =
  /AccessDenied|not available for this account|don't have access to the model|model .*(does not exist|not found|is not supported|isn't supported)|ResourceNotFound|invalid model|model identifier is invalid|not_found_error/i;

export function classifyProviderFailure(f: {
  status: number;
  message: string;
}): ProviderFailureKind {
  if (f.status === 403 || f.status === 404) return "model_unavailable";
  return MODEL_UNAVAILABLE_RE.test(f.message) ? "model_unavailable" : "other";
}

/** What Settings → AI shows for a provider whose secret is set. */
export type ModelStatus = "callable" | "not_callable" | "unknown";
