import { focusManager, MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { isApiError, isNotAvailable } from "@academorix/api";
import { AppState } from "react-native";

import { probeNow } from "./connectivity";

import { reportRequestError } from "./support-session";
import { RequestTimeoutError } from "./timed-fetch";

export const queryClient = new QueryClient({
  // An ended support session answers "support access ended": the session drops its token (2.5).
  queryCache: new QueryCache({ onError: reportRequestError }),
  mutationCache: new MutationCache({ onError: reportRequestError }),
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
        !isApiError(error, "unauthenticated") &&
        // A read that already waited the full deadline: show Try again instead of waiting again.
        !(error instanceof RequestTimeoutError),
    },
  },
});

// Back in the foreground = focused (CXF-008): stale reads on screen refetch (pickup codes,
// schedule, a child's access) and, when offline, the API is re-checked at once.
focusManager.setEventListener((handleFocus) => {
  const sub = AppState.addEventListener("change", (state) => {
    handleFocus(state === "active");
    if (state === "active") probeNow();
  });
  return () => sub.remove();
});
