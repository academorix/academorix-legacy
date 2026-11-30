import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { isApiError, isNotAvailable } from "@academorix/api";

import { dropSettledPassSecret } from "./pass-secret-cache.function";
import { reportRequestError } from "./support-session.function";

const mutationCache: MutationCache = new MutationCache({
  onError: reportRequestError,
  // An issued wallet pass (a bearer secret) never lingers in the cache, even when the sheet closed while
  // the request ran: gone as soon as its observers have the answer (MV3, cache time zero).
  onSettled: (data, _error, _variables, _context, mutation) => {
    dropSettledPassSecret(mutationCache, data, mutation);
  },
});

export const queryClient = new QueryClient({
  // An ended support session answers "support access ended": the session drops its token (2.5).
  queryCache: new QueryCache({ onError: reportRequestError }),
  mutationCache,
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
