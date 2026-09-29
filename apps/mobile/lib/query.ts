import { QueryClient } from "@tanstack/react-query";
import { isApiError, isNotAvailable } from "@academorix/api";

export const queryClient = new QueryClient({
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
