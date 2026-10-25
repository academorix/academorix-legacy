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

/**
 * A failure worth one automatic retry (CON-owner-1, CON-034): no answer at all, or the server
 * failed (5xx — a cold instance, an internal hiccup). Never a refusal the person can act on.
 */
export function isTransientFailure(e: unknown): boolean {
  return isNetworkFailure(e) || isIdentityError(e, "server") || isApiError(e, "unavailable");
}

/** Run `fn`; on a transient failure wait `delayMs` and run it once more. */
export async function withOneRetry<T>(fn: () => Promise<T>, delayMs = 800): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (!isTransientFailure(e)) throw e;
    await new Promise((r) => setTimeout(r, delayMs));
    return fn();
  }
}
