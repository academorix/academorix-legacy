/*
 * What the app does when it cannot read the session at cold start (ACA-2949).
 *
 * At launch the session provider reads the stored session (`identity.session()`) and then `me`
 * (`api.me()`). Either read can fail for two very different reasons:
 *   - the server REFUSED the member: the session is gone or no longer valid (unauthenticated), or
 *     the account is not for the app (console only). The member goes to the sign-in screen;
 *   - the server could not ANSWER: no connection, a timeout, a 5xx, a proxy page. That says
 *     nothing about the member's session, so it must never sign them out. The app shows the shared
 *     can't-reach state with Try again, and the token in SecureStore is left alone.
 *
 * Fail safe in the member's favour: only a real refusal is "refused", everything else (including an
 * error this code has never seen) is "unreachable", so an outage never signs anyone out.
 *
 * Pure (no React or native import): unit-tested in node (`session-boot.test.ts`); `session.tsx`
 * wires it.
 */

import { isApiError } from "@academorix/api";
import { isIdentityError } from "@academorix/identity";

/** How a failed cold-start session read is handled (see the file header). */
export type BootFailure = "refused" | "unreachable";

/**
 * Whether a failed cold-start read is a real refusal (sign the member out) or a failure to get an
 * answer (show can't-reach, keep the token). Only `unauthenticated` (from the identity client or
 * the API) and `console_only` are refusals.
 */
export function bootFailure(error: unknown): BootFailure {
  if (isIdentityError(error, "unauthenticated") || isIdentityError(error, "console_only"))
    return "refused";
  if (isApiError(error, "unauthenticated")) return "refused";
  return "unreachable";
}
