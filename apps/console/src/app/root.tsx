import { Spinner } from "@heroui/react";
import { Suspense, useEffect, type ReactNode } from "react";
import { RouterProvider as AriaRouterProvider } from "react-aria-components";
import {
  isRouteErrorResponse,
  Link,
  Outlet,
  useHref,
  useLocation,
  useNavigate,
  useRouteError,
  type NavigateOptions,
} from "react-router";

import { ConfigGate, MemberConfigSync } from "@/components/config-gate";
import { AssistantProvider } from "@/components/dashboard/assistant";
import { PageHelpProvider } from "@/components/dashboard/help";
import { ConsoleRefine } from "@/components/dashboard/refine";
import { RouteGate } from "@/components/dashboard/route-gate";
import { SpotIllustration } from "@/components/dashboard/spot-illustration";
import { ConsoleShell } from "@/components/dashboard/shell";
import { JourneyAutoOpen } from "@/components/onboarding/journey-gate";
import { RowsSkeleton } from "@/components/dashboard/ui";
import { ConsoleAnalytics } from "@/lib/analytics";
import { useI18n, useT } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { CONFIG_ERROR } from "@/lib/config";
import { ConsoleSessionProvider, useConsoleSession } from "@/lib/console-session";
import { useLiveModulesVersion } from "@/lib/remote-config";
import { ConsoleTenancy } from "@/lib/tenancy";
import { ThemeSync } from "@/lib/theme-sync";

declare module "react-aria-components" {
  interface RouterConfig {
    routerOptions: NavigateOptions;
  }
}

/**
 * A staging / production build with no backend configured. It never falls back to demo data;
 * it says so. Static text on purpose: no providers (i18n, session) are mounted behind it.
 */
function ConfigErrorScreen({ reason }: { reason: string }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-background px-4" role="alert">
      <div className="max-w-md space-y-3 text-center">
        <h1 className="type-h2">This app isn&apos;t configured</h1>
        <p className="type-small text-muted">
          This build has no backend to talk to, so it won&apos;t show demo data. Ask whoever
          deployed it to check the build settings.
        </p>
        <p className="type-small text-muted" dir="rtl" lang="ar">
          هذا الإصدار غير مرتبط بخادم، لذلك لن يعرض بيانات تجريبية.
        </p>
        <p className="type-caption font-mono text-muted" dir="ltr">
          {reason}
        </p>
      </div>
    </div>
  );
}

/** Root route: react-aria links navigate through React Router; the console session. */
export function AppRoot() {
  return CONFIG_ERROR ? <ConfigErrorScreen reason={CONFIG_ERROR} /> : <ConfiguredRoot />;
}

function ConfiguredRoot() {
  const navigate = useNavigate();
  return (
    <AriaRouterProvider navigate={(to, options) => void navigate(to, options)} useHref={useHref}>
      <ConsoleAnalytics>
        {/* Remote config (spec 042): update / maintenance / offline before anything else. */}
        <ConfigGate>
          <ConsoleSessionProvider>
            <Outlet />
          </ConsoleSessionProvider>
        </ConfigGate>
      </ConsoleAnalytics>
    </AriaRouterProvider>
  );
}

function FullScreenSpinner({ label }: { label?: string }) {
  const t = useT();
  return (
    <div
      aria-busy="true"
      className="loading-delayed grid min-h-dvh place-items-center bg-background"
      role="status"
    >
      <Spinner aria-label={label ?? t("console.state.loading")} />
    </div>
  );
}

/** Every route except /sign-in requires a console session. */
export function ConsoleGate() {
  const t = useT();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const { status, me, ended } = useConsoleSession();
  // A new Member Config module set re-renders the shell, nav and route gate (spec 042, 5.5).
  useLiveModulesVersion();

  useEffect(() => {
    if (status !== "signed_out") return;
    const next = encodeURIComponent(pathname + search);
    // Spec 044 Requirement 9: an expired / revoked session keeps the way back; a sign-out ends
    // on the signed-out screen.
    if (ended === "expired") void navigate(`/session-expired?next=${next}`, { replace: true });
    else if (ended === "signed_out") void navigate("/signed-out", { replace: true });
    else void navigate(`/sign-in?next=${next}`, { replace: true });
  }, [status, ended, pathname, search, navigate]);

  if (status !== "ready") return <FullScreenSpinner label={t("console.common.loading.console")} />;
  return (
    <ConsoleRefine>
      <MemberConfigSync key={me?.activeTenantId ?? "none"} tenantId={me?.activeTenantId ?? null} />
      <ConsoleTenancy>
        {/* Spec 043: the academy theme + the member's appearance into the theme runtime. */}
        <ThemeSync />
        <AssistantProvider>
          {/* A new account's journey opens before the home screen (spec 045). */}
          <JourneyAutoOpen />
          {/* One page-help drawer for the console (PageHelp ⓘ, FieldHelp "Learn more"). */}
          <PageHelpProvider>
            <ConsoleShell>
              <Suspense fallback={<PageSkeleton />}>
                {/* A role opens only its areas (a coach: their teams'); else a calm note. */}
                <RouteGate>
                  <Outlet />
                </RouteGate>
              </Suspense>
            </ConsoleShell>
          </PageHelpProvider>
        </AssistantProvider>
      </ConsoleTenancy>
    </ConsoleRefine>
  );
}

/**
 * The onboarding journeys (spec 045): signed in like the console, but full screen — no shell,
 * no tenancy chrome — so the first run reads as one focused flow.
 */
export function OnboardingGate() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const { status } = useConsoleSession();
  useEffect(() => {
    if (status === "signed_out")
      void navigate(`/sign-in?next=${encodeURIComponent(pathname + search)}`, { replace: true });
  }, [status, pathname, search, navigate]);
  if (status !== "ready") return <FullScreenSpinner />;
  return (
    <Suspense fallback={<FullScreenSpinner />}>
      <Outlet />
    </Suspense>
  );
}

export function PageSkeleton() {
  return (
    <div className="loading-delayed space-y-6">
      <div className="h-9 w-56 animate-pulse rounded-md bg-surface-secondary" />
      <RowsSkeleton rows={8} />
    </div>
  );
}

/**
 * A lazily loaded page: document title, its own suspense boundary, and the overlay outlet.
 * `fullScreen` pages (auth, onboarding) have no shell, so they load behind a centred spinner,
 * not the shell's table skeleton.
 */
export function RoutePage({
  title,
  fullScreen = false,
  children,
}: {
  title?: AcademorixMessageKey;
  fullScreen?: boolean;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <>
      {title ? <title>{t("console.routeTitle.withApp", { page: t(title) })}</title> : null}
      <Suspense fallback={fullScreen ? <FullScreenSpinner /> : <PageSkeleton />}>
        {children}
      </Suspense>
      {/* Child routes (drawers, focus sheets) render over the page. */}
      <Suspense fallback={null}>
        <Outlet />
      </Suspense>
    </>
  );
}

export { FullScreenSpinner };

/** Route error boundary: a calm message instead of React Router's developer screen. */
export function RouteError() {
  const t = useT();
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  if (import.meta.env.DEV) console.error(error);
  return (
    <div className="grid min-h-dvh place-items-center bg-background px-4" role="alert">
      <div className="max-w-sm space-y-3 text-center">
        <SpotIllustration className="mx-auto mb-4 max-w-[280px]" name="error" />
        <h1 className="type-h2">
          {notFound ? t("console.planned.pageNotFound") : t("console.routeError.somethingWrong")}
        </h1>
        <p className="type-small text-muted">
          {notFound ? t("console.routeError.notFoundBody") : t("console.routeError.errorBody")}
        </p>
        <Link className="font-semibold underline underline-offset-4" to="/">
          {t("console.routeError.back")}
        </Link>
      </div>
    </div>
  );
}
