import { isApiError } from "@academorix/api";
import { isIdentityError } from "@academorix/identity";

/*
 * "The request never got an answer" — the browser's `TypeError: Failed to fetch`, wrapped by the
 * API client as an `unavailable` error with status 0 / code `network`, or by the identity client
 * as `IdentityError("network")`. Screens show the translated `auth.error.network` for it, never
 * the browser's raw text.
 */
export function isNetworkFailure(e: unknown): boolean {
  if (isIdentityError(e, "network")) return true;
  if (isApiError(e, "unavailable")) {
    const http = e as { status?: unknown; encoreCode?: unknown };
    return http.status === 0 || http.encoreCode === "network";
  }
  return e instanceof TypeError;
}
