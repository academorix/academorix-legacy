import { Spinner } from "@heroui/react";
import { lazy, Suspense, useEffect, useMemo, type ReactNode } from "react";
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
import { setMemoryScope } from "@/components/dashboard/crud/table-memory";
import { PreferencesSync, TableLayoutSync } from "@/components/platform";
import { JourneyAutoOpen } from "@/components/onboarding/journey-gate";
import { FormSkeleton, KpiSkeleton, RowsSkeleton } from "@/components/dashboard/ui";
import { ConsoleAnalytics } from "@/lib/analytics";
import { useAuthAcademy } from "@/lib/auth-branding";
import { LocaleSync, useI18n, useT } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { CONFIG_ERROR } from "@/lib/config";
import { reportError } from "@/lib/error-reporting";
import { ConsoleSessionProvider, useConsoleSession } from "@/lib/console-session";
import { cachedBootstrap, useLiveModulesVersion } from "@/lib/remote-config";
import { IS_DESKTOP_BUILD } from "@/lib/desktop/runtime";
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

/** The "can't reach Academorix" banner (docs/adr/0025): a separate chunk that only the desktop build ever loads. */
const ConnectionBanner = IS_DESKTOP_BUILD
  ? lazy(() => import("@/components/desktop/connection-banner"))
  : null;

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
            {ConnectionBanner ? (
              <Suspense fallback={null}>
                <ConnectionBanner />
              </Suspense>
            ) : null}
            <Outlet />
          </ConsoleSessionProvider>
        </ConfigGate>
      </ConsoleAnalytics>
    </AriaRouterProvider>
  );
}

/**
 * The academy's public branding for the first-load screen, before the session answers: the last
 * Bootstrap Config this browser stored, else the device-remembered academy for the workspace hint.
 */
function useLoaderBrand(): { name: string; light: string | null; dark: string | null } | null {
  const remembered = useAuthAcademy();
  const cached = useMemo(() => cachedBootstrap()?.payload.academy ?? null, []);
  if (cached) return { name: cached.name, light: cached.logo.light, dark: cached.logo.dark };
  return remembered
    ? { name: remembered.name, light: remembered.logoUrl, dark: remembered.logoUrl }
    : null;
}

function FullScreenSpinner({ label }: { label?: string }) {
  const t = useT();
  const brand = useLoaderBrand();
  const light = brand?.light ?? brand?.dark;
  const dark = brand?.dark ?? brand?.light;
  return (
    <div aria-busy="true" className="grid min-h-dvh place-items-center bg-background" role="status">
      <div className="flex flex-col items-center gap-4">
        {light && dark ? (
          <>
            <img alt="" className="size-14 rounded-xl object-contain dark:hidden" src={light} />
            <img
              alt=""
              className="hidden size-14 rounded-xl object-contain dark:block"
              src={dark}
            />
          </>
        ) : null}
        {brand ? <p className="type-small font-semibold">{brand.name}</p> : null}
        <Spinner aria-label={label ?? t("console.state.loading")} />
      </div>
    </div>
  );
}

/** Where a signed-out visitor goes, keeping the way back (spec 044 Requirement 9). */
function useSignedOutRedirect() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const { status, me, ended } = useConsoleSession();
  useEffect(() => {
    if (status !== "signed_out") return;
    const next = encodeURIComponent(pathname + search);
    // Spec 044 Requirement 9: an expired / revoked session keeps the way back; a sign-out ends
    // on the signed-out screen.
    if (ended === "expired") void navigate(`/session-expired?next=${next}`, { replace: true });
    else if (ended === "signed_out") void navigate("/signed-out", { replace: true });
    else void navigate(`/sign-in?next=${next}`, { replace: true });
  }, [status, ended, pathname, search, navigate]);
  return { status, me };
}

/** Every route except /sign-in requires a console session. */
export function ConsoleGate() {
  const t = useT();
  const { status, me } = useSignedOutRedirect();
  // A new Member Config module set re-renders the shell, nav and route gate (spec 042, 5.5).
  useLiveModulesVersion();

  // Before any table mounts: saved views are keyed by user and academy (idempotent).
  setMemoryScope(me?.user.id ?? null, me?.activeTenantId ?? null);
  if (status !== "ready") return <FullScreenSpinner label={t("console.common.loading.console")} />;
  return (
    <ConsoleRefine>
      <MemberConfigSync key={me?.activeTenantId ?? "none"} tenantId={me?.activeTenantId ?? null} />
      <ConsoleTenancy>
        {/* Spec 043: the academy theme + the member's appearance into the theme runtime. */}
        <ThemeSync />
        <PreferencesSync />
        <TableLayoutSync userId={me?.user.id ?? null} tenantId={me?.activeTenantId ?? null} />
        <LocaleSync />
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
 * The front-desk check-in station (backlog 3D.7): the console's session, academy theme and
 * route gate (role + module switch), but no shell — no nav, no assistant, no page help — so the
 * whole screen is the station and nothing on it leads elsewhere.
 */
export function KioskGate() {
  const { status, me } = useSignedOutRedirect();
  useLiveModulesVersion();
  if (status !== "ready") return <FullScreenSpinner />;
  return (
    <ConsoleRefine>
      <MemberConfigSync key={me?.activeTenantId ?? "none"} tenantId={me?.activeTenantId ?? null} />
      <ConsoleTenancy>
        <ThemeSync />
        <PreferencesSync />
        <Suspense fallback={<FullScreenSpinner />}>
          <RouteGate>
            <Outlet />
          </RouteGate>
        </Suspense>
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

/** The route fallback, shaped like the page that replaces it: a list (default), the home KPIs, or a form. */
export function PageSkeleton({ shape = "list" }: { shape?: "list" | "kpi" | "form" }) {
  return (
    <div className="loading-delayed space-y-6">
      <div className="h-9 w-56 animate-pulse rounded-md bg-surface-secondary" />
      {shape === "kpi" ? (
        <KpiSkeleton rows={8} />
      ) : shape === "form" ? (
        <FormSkeleton />
      ) : (
        <RowsSkeleton rows={8} />
      )}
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
  shape,
  children,
}: {
  title?: AcademorixMessageKey;
  fullScreen?: boolean;
  shape?: "list" | "kpi" | "form";
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <>
      {title ? <title>{t("console.routeTitle.withApp", { page: t(title) })}</title> : null}
      <Suspense fallback={fullScreen ? <FullScreenSpinner /> : <PageSkeleton shape={shape} />}>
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
  useEffect(() => {
    // A route response (404, a thrown Response) is an answer; anything else is a fault. A render
    // error also reaches React's `onCaughtError`: Sentry's dedupe drops the second copy.
    if (!isRouteErrorResponse(error)) reportError(error, { area: "route" });
  }, [error]);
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
