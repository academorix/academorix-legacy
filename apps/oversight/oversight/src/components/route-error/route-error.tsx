import { isApiError } from "@academorix/oversight-api";
import { ArrowRotateLeft, CircleExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect } from "react";
import { useRouteError } from "react-router";

import { ErrorState } from "@/components/kit-console/error-state";
import { ActionLink } from "@/components/pressable/pressable";
import { reportError } from "@/functions/error-reporting.function";
import { useI18n } from "@/components/i18n/i18n";
import { buildId } from "@/functions/mode.function";
import { isChunkLoadError, requestIdOf } from "@/functions/route-error.function";

/*
 * The error element of a route (ui.md 5g.7 "Error", ADR 0008): what an official sees when a page
 * throws while it draws or a lazy chunk does not arrive, instead of React Router's developer page.
 * `kind="app"` is the root's, a whole page with no shell (the shell may be what failed);
 * `kind="section"` sits inside the shell, so the rail stays and only the page is replaced.
 *
 *   - a failed lazy chunk after a deploy: "A new version is available" with Reload;
 *   - an `ApiError` or any other fault: the shared `ErrorState` (classed by the error) with a
 *     retry, which reloads the page (a render error does not clear by itself);
 *   - a reference line (the server's request id) when the error carries one, so support can find
 *     the call; never a stack, never the error's own message;
 *   - a way out: the command centre.
 * The fault goes to `reportError` once (ADR 0008's reporter, `lib/sentry.ts`, when the build has one) and, on a dev
 * server, to the console.
 */
export function RouteError({ kind }: { kind: "app" | "section" }) {
  const { t } = useI18n();
  const error = useRouteError();
  const stale = isChunkLoadError(error);
  const requestId = isApiError(error) ? requestIdOf(error) : undefined;
  useEffect(() => {
    reportError(error, { area: kind === "app" ? "app" : "route", staleChunk: stale || undefined });
    if (import.meta.env.DEV) console.error(error);
  }, [error, kind, stale]);
  const reload = () => window.location.reload();
  return (
    <main
      className={
        kind === "app"
          ? "mx-auto grid min-h-dvh w-full max-w-xl place-items-center bg-background px-6"
          : "mx-auto grid min-h-[60vh] w-full max-w-xl place-items-center px-4 py-10"
      }
      data-route-error={stale ? "stale" : "fault"}
    >
      <div className="flex w-full flex-col items-center gap-4 text-center">
        {stale ? (
          <div
            className="flex flex-col items-center gap-3 px-4 py-6"
            data-testid="error-note"
            role="alert"
          >
            <CircleExclamation aria-hidden className="size-6 text-warning" />
            <h1 className="font-semibold">{t("oversight.routeError.update.title")}</h1>
            <p className="max-w-sm text-sm text-muted">{t("oversight.routeError.update.body")}</p>
            <Button size="sm" variant="primary" onPress={reload}>
              <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
              {t("oversight.routeError.update.reload")}
            </Button>
          </div>
        ) : (
          <ErrorState error={error} onRetry={reload} />
        )}
        {requestId ? (
          <p className="text-xs text-muted">
            {t("oversight.routeError.reference")}{" "}
            <span dir="ltr" className="font-mono">
              {requestId}
            </span>
          </p>
        ) : null}
        {/* The build that drew this page: what support asks for first, beside the call's reference. */}
        <p className="text-xs text-muted">
          {t("oversight.build.label", { id: `\u2066${buildId}\u2069` })}
        </p>
        <ActionLink href="/">{t("oversight.routeError.home")}</ActionLink>
      </div>
    </main>
  );
}
