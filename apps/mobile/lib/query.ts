import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { isApiError, isNotAvailable } from "@academorix/api";

import { reportRequestError as reportFault } from "./error-reporting";
import { reportRequestError } from "./support-session";

/** Every failed request: the support session may have ended, and a server fault is reported. */
function onRequestError(e: unknown): void {
  reportRequestError(e);
  reportFault(e);
}

export const queryClient = new QueryClient({
  // An ended support session answers "support access ended": the session drops its token (2.5).
  queryCache: new QueryCache({ onError: onRequestError }),
  mutationCache: new MutationCache({ onError: onRequestError }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Don't retry what a retry can't fix.
      retry: (count, error) =>
        count < 2 &&
        !isNotAvailable(error) &&
        !isApiError(error, "invalid_argument") &&
        !isApiError(error, "failed_precondition") &&
        !isApiError(error, "not_found") &&
        !isApiError(error, "permission_denied") &&
        !isApiError(error, "unauthenticated"),
    },
  },
});
