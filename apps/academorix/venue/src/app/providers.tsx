import { isNotAvailable } from "@academorix/api";
import { ApiProvider, ConfigEnvironment, RealtimeProvider } from "@academorix/api/react";
import { NotifyRegion } from "@academorix/ui/web";
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import { VenueI18n } from "@/components/i18n/venue-i18n";
import { api, realtime } from "@/functions/backend.function";
import { APP_ENV } from "@/functions/config.function";

/** Codes that are an answer, not a fault: retrying can't change them. */
const FINAL = new Set([
  "invalid_argument",
  "failed_precondition",
  "not_found",
  "permission_denied",
  "unauthenticated",
]);

/**
 * True for a failure a retry can't fix. Reads fail as an `ApiError` from the hooks, with its `code` riding along.
 */
function isFinalAnswer(error: unknown): boolean {
  if (isNotAvailable(error)) return true;
  if (typeof error !== "object" || error === null) return false;
  const e = error as { code?: unknown; notAvailable?: unknown };
  return e.notAvailable === true || (typeof e.code === "string" && FINAL.has(e.code));
}

/**
 * App-wide providers for Venue. Night (dark) is the default theme (brand rule; the pre-paint script in index.html
 * paints the person's own choice and the academy's colours before React starts). The router-aware bits (the
 * session, the tenancy, the lock) live in the root route, inside the router.
 */
export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
            // An answer (no access, not found, "not available yet") is final: show it now, with its retry button,
            // instead of a skeleton for the length of three backoffs. Only a network failure or a server hiccup
            // is retried (twice).
            retry: (count: number, error: unknown) => count < 2 && !isFinalAnswer(error),
          },
        },
        queryCache: new QueryCache(),
        mutationCache: new MutationCache(),
      }),
  );

  return (
    <VenueI18n>
      <QueryClientProvider client={queryClient}>
        <ApiProvider client={api}>
          <ConfigEnvironment env={APP_ENV}>
            <RealtimeProvider realtime={realtime}>{children}</RealtimeProvider>
            {/* The one toast region: bottom centre, 460 px, three at most (ui.md "Feedback"). */}
            <NotifyRegion />
          </ConfigEnvironment>
        </ApiProvider>
      </QueryClientProvider>
    </VenueI18n>
  );
}
