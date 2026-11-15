import type { ErrorCode } from "@academorix/domain";
import { APIError } from "encore.dev/api";

import { coded, guard, withCode } from "../../lib/errors";
import { ContentUnavailable } from "./content-store";

/*
 * Stable codes of the content bridge. They are not in the shared catalogue yet (`error-codes-platform.ts`
 * belongs to the foundation: see the build report, "needsFromFoundation"), so the strings are typed
 * through one cast here. Once the catalogue has them the cast is harmless.
 */
export const CONTENT_CODES = [
  "website_content_blocked",
  "website_content_invalid",
  "website_content_state",
  "website_content_unavailable",
  "website_redirect_invalid",
  "website_redirect_exists",
] as const;
export type ContentCode =
  | "website_content_blocked"
  | "website_content_invalid"
  | "website_content_state"
  | "website_content_unavailable"
  | "website_redirect_invalid"
  | "website_redirect_exists";

const c = (code: ContentCode): ErrorCode => code as ErrorCode;

export const contentError = {
  /** A publish or save the checks refuse (the message lists why). */
  blocked: (message: string) => coded.failedPrecondition(c("website_content_blocked"), message),
  invalid: (message: string) => coded.invalidArgument(c("website_content_invalid"), message),
  /** The state does not allow it (nothing to publish, a revision that is not this page's...). */
  state: (message: string) => coded.failedPrecondition(c("website_content_state"), message),
  redirectInvalid: (message: string) =>
    coded.invalidArgument(c("website_redirect_invalid"), message),
  redirectExists: (message: string) => coded.alreadyExists(c("website_redirect_exists"), message),
  unavailable: (message: string) =>
    withCode(APIError.unavailable(message), c("website_content_unavailable")),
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
