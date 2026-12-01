import { isNotAvailable } from "@academorix/api";
import { ApiProvider, ConfigEnvironment, RealtimeProvider } from "@academorix/api/react";
import { NotifyRegion } from "@academorix/ui/web";
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import { api, backend } from "@/functions/api.function";
import { APP_ENV } from "@/functions/config.function";
import { reportRequestError } from "@/functions/error-reporting.function";
import { NotifyBridge, PreferencesProvider } from "@/components/platform";
import { AppUpdateHost } from "@/components/platform/app-update-host";
import { promptSecurityFor } from "@/components/platform/security-prompt";
import { ConsoleI18n } from "@/components/i18n/i18n";
import { ThemeProvider } from "@/components/theme/theme";

/** Codes that are an answer, not a fault: retrying can't change them. */
const FINAL = new Set([
  "invalid_argument",
  "failed_precondition",
  "not_found",
  "permission_denied",
  "unauthenticated",
]);

/**
 * True for a failure a retry can't fix. Reads fail as an `ApiError` from the hooks and as a
 * Refine `HttpError` (whose `code` rides along) from the data provider — both are checked.
 */
function isFinalAnswer(error: unknown): boolean {
  if (isNotAvailable(error)) return true;
  if (typeof error !== "object" || error === null) return false;
  const e = error as { code?: unknown; notAvailable?: unknown };
  return e.notAvailable === true || (typeof e.code === "string" && FINAL.has(e.code));
}

/**
 * App-wide providers for the console SPA. Night (dark) is the console's default theme
 * (brand rule); light is supported. The router-aware bits (react-aria's RouterProvider,
 * the session, Refine) live in the root route, inside the router.
 */
export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        // Server faults and bugs reach the error tracker; answers the member can act on don't.
        queryCache: new QueryCache({ onError: reportRequestError }),
        // Row 20.7: a money moment refused for want of a second factor opens the enrolment
        // prompt, whichever screen made the call.
        mutationCache: new MutationCache({
          onError: (error) => {
            reportRequestError(error);
            promptSecurityFor(error);
          },
        }),
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
            // An answer (no access, not found, "not available yet") is final: show it now, with
            // its retry button, instead of a skeleton for the length of three backoffs. Only a
            // network failure or a server hiccup is retried (twice).
            retry: (count: number, error: unknown) => count < 2 && !isFinalAnswer(error),
          },
        },
      }),
  );

  return (
    <ThemeProvider defaultTheme="dark">
      <ConsoleI18n>
        <NotifyBridge />
        <QueryClientProvider client={queryClient}>
          <ApiProvider client={api}>
            <ConfigEnvironment env={APP_ENV}>
              <PreferencesProvider>
                <RealtimeProvider realtime={backend?.realtime ?? null}>{children}</RealtimeProvider>
              </PreferencesProvider>
              {/* The one toast region: bottom centre, 460 px, three at most (ui.md "Feedback"). */}
              <NotifyRegion />
              {/* "A new version is ready" with Reload, once a day (ACA-2936, ui.md "App updates"). */}
              <AppUpdateHost />
            </ConfigEnvironment>
          </ApiProvider>
        </QueryClientProvider>
      </ConsoleI18n>
    </ThemeProvider>
  );
}
