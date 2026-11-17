// Academorix file contract:
// Purpose: Defines the stable error codes of the content bridge and a guard that turns an unreachable content engine into a 503.
// Boundary: what content.error declares and nothing the rest of the content module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { APIError } from "encore.dev/api";

import { coded, guard, withCode } from "../../../../../../lib/errors";
import { ContentUnavailable } from "../services/content-store.service";

/* Stable codes of the content bridge: they are in the shared catalogue (`error-codes-platform.ts`, `// website`). */

export const contentError = {
  /** A publish or save the checks refuse (the message lists why). */
  blocked: (message: string) => coded.failedPrecondition("website_content_blocked", message),
  invalid: (message: string) => coded.invalidArgument("website_content_invalid", message),
  /** The state does not allow it (nothing to publish, a revision that is not this page's...). */
  state: (message: string) => coded.failedPrecondition("website_content_state", message),
  redirectInvalid: (message: string) => coded.invalidArgument("website_redirect_invalid", message),
  redirectExists: (message: string) => coded.alreadyExists("website_redirect_exists", message),
  unavailable: (message: string) =>
    withCode(APIError.unavailable(message), "website_content_unavailable"),
};

/** `guard`, plus: the content engine not answering is `unavailable` (503), never a bare internal error. */
export async function contentGuard<T>(fn: () => Promise<T>): Promise<T> {
  return guard(async () => {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof ContentUnavailable)
        throw contentError.unavailable(
          e.reason === "not_configured"
            ? "the content engine is not set up for this environment yet"
            : "the content engine did not answer; published pages on the site are not affected",
        );
      throw e;
    }
  });
}
