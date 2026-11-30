import { isApiError, stableErrorCode } from "@academorix/api";

import type { T } from "@/src/types/message.type";

/**
 * A failed request's sentence for a toast: the catalogue's text for its stable code
 * (`error.code.<code>`, backlog K1) when there is one, else an ApiError's own message, else generic.
 */
export function errorText(t: T, e: unknown): string {
  const code = stableErrorCode(e);
  const coded = code ? t.dynamic(`error.code.${code}`, "") : "";
  if (coded.trim()) return coded;
  if (isApiError(e, "aborted")) return t("mobile.labels.error.aborted");
  return isApiError(e) ? e.message : t("mobile.labels.error.generic");
}
