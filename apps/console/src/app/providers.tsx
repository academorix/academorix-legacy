import { isNotAvailable } from "@academorix/api";
import {
  ApiProvider,
  ConfigEnvironment,
  queryKeys,
  RealtimeProvider,
  tenancyKeys,
} from "@academorix/api/react";
import { Toast } from "@heroui/react";
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import { api, backend } from "@/lib/api";
import { APP_ENV } from "@/lib/config";
import { reportRequestError } from "@/lib/error-reporting";
import { NotifyBridge, PreferencesProvider } from "@/components/platform";
import { ConsoleI18n } from "@/lib/i18n";
import { ThemeProvider } from "@/lib/theme";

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

const errorCode = (error: unknown): unknown =>
  typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;

/** At most one `me` re-read per this long, however many reads fail at once. */
const ACCESS_RECHECK_MS = 10_000;
let accessCheckedAt = 0;

/**
 * Any read or write the server answered `unauthenticated` (a session ended or revoked
 * elsewhere) or `permission_denied` (a role, grant or membership changed) re-reads who the
 * person is and where (CXF-002 / CXF-005): a 401 on `me` ends the session on this tab, a new
 * role or grant updates the nav and buttons. `me` and the tenancy snapshot themselves are not
 * a trigger (their own refusals are handled by the session gate).
 */
function recheckAccess(qc: QueryClient, error: unknown, key?: readonly unknown[]) {
  const code = errorCode(error);
  if (code !== "unauthenticated" && code !== "permission_denied") return;
  if (key?.[0] === queryKeys.me[0] || key?.[0] === tenancyKeys.snapshot[0]) return;
  const now = Date.now();
  if (now - accessCheckedAt < ACCESS_RECHECK_MS) return;
  accessCheckedAt = now;
  void qc.invalidateQueries({ queryKey: queryKeys.me });
  void qc.invalidateQueries({ queryKey: tenancyKeys.snapshot });
}

/**
 * App-wide providers for the console SPA. Night (dark) is the console's default theme
 * (brand rule); light is supported. The router-aware bits (react-aria's RouterProvider,
 * the session, Refine) live in the root route, inside the router.
 */
export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => {
    const qc: QueryClient = new QueryClient({
        // Server faults and bugs reach the error tracker; answers the member can act on don't.
        queryCache: new QueryCache({
          onError: (error, query) => {
            reportRequestError(error);
            recheckAccess(qc, error, query.queryKey);
          },
        }),
        mutationCache: new MutationCache({
          onError: (error) => {
            reportRequestError(error);
            recheckAccess(qc, error);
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
      });
    return qc;
  });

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
              <Toast.Provider placement="bottom end" />
            </ConfigEnvironment>
          </ApiProvider>
        </QueryClientProvider>
      </ConsoleI18n>
    </ThemeProvider>
  );
}
