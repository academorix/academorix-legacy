/**
 * The Turnstile check (ADR 0083 section 6 step 2, ADR 0050). Siteverify gets the secret and the
 * token only: never `remoteip` (data minimisation, CTO 1 Dec). The token is not stored. Any
 * failure (no token, no secret, network error, wrong action) is a refusal: fail closed.
 */

/** Cloudflare's siteverify endpoint. */
export const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** The widget action the public help panel renders with (as the Encore path). */
export const TURNSTILE_ACTION = "public-help";

/** How long siteverify may take before the check fails. */
export const SITEVERIFY_TIMEOUT_MS = 5000;

/** The fetch this module calls (the global `fetch`, or a fake in tests). */
export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/** The siteverify form: the secret and the token, and nothing about the visitor. */
export function siteverifyForm(secret: string, token: string): URLSearchParams {
  return new URLSearchParams({ secret, response: token });
}

/** Whether the visitor passed the Turnstile check for this widget's action. */
export async function verifyTurnstile(
  token: string,
  secret: string,
  fetchFn: FetchLike,
): Promise<boolean> {
  if (!token || !secret) return false;
  try {
    const res = await fetchFn(SITEVERIFY_URL, {
      method: "POST",
      body: siteverifyForm(secret, token),
      signal: AbortSignal.timeout(SITEVERIFY_TIMEOUT_MS),
    });
    if (!res.ok) return false;
    const out = (await res.json()) as { success?: unknown; action?: unknown };
    return out.success === true && out.action === TURNSTILE_ACTION;
  } catch {
    return false;
  }
}
