import { BootSplash } from "@academorix/web-ui";
import { Link } from "@heroui/react";
import { ErrorState, StatePage } from "@academorix/web-ui/states";
import { LockGate, useSessionLock } from "@academorix/web-ui/lock";
import { Suspense, useEffect, type ReactNode } from "react";
import { RouterProvider as AriaRouterProvider } from "react-aria-components";
import {
  isRouteErrorResponse,
  Outlet,
  useMatches,
  useNavigate,
  useRouteError,
  type NavigateOptions,
} from "react-router";

import { VenueConfigGate } from "@/components/config/venue-config-gate";
import { useT } from "@/components/i18n/venue-i18n";
import { VenueStrings } from "@/components/i18n/venue-strings";
import { VenueLockScreen } from "@/components/security/venue-lock-screen";
import { useVenueSession, VenueSessionProvider } from "@/components/session/venue-session";
import { VenueShell } from "@/components/shell/venue-shell";
import { VenueTenancy } from "@/components/tenancy/venue-tenancy";
import { CONSOLE_HOME_PATH } from "@/constants/product.constant";
import { identity } from "@/functions/backend.function";
import { BOOT_ACADEMY } from "@/functions/boot-academy.function";
import { CONFIG_ERROR } from "@/functions/config.function";
import { openPath, signInUrl } from "@/functions/product-path.function";
import { sessionLock } from "@/functions/session-lock.function";

declare module "react-aria-components" {
  interface RouterConfig {
    routerOptions: NavigateOptions;
  }
}

/**
 * A staging or production build with no backend configured. It never falls back to demo data; it says so. Static
 * text on purpose: no providers (i18n, session) are mounted behind it.
 */
function ConfigErrorScreen({ reason }: { reason: string }) {
  return (
    <StatePage
      body={
        <>
          This build has no backend to talk to, so it won&apos;t show demo data. Ask whoever
          deployed it to check the build settings.
        </>
      }
      fullScreen
      illustration="error"
      role="alert"
      title={<>This app isn&apos;t configured</>}
    >
      <p className="type-small text-center text-muted" dir="rtl" lang="ar">
        هذا الإصدار غير مرتبط بخادم، لذلك لن يعرض بيانات تجريبية.
      </p>
      <p className="type-caption text-center font-mono text-muted" dir="ltr">
        {reason}
      </p>
    </StatePage>
  );
}

/** Root route: React Aria's links follow Venue's own addresses in the app and load the console's as documents. */
export function AppRoot() {
  return CONFIG_ERROR ? <ConfigErrorScreen reason={CONFIG_ERROR} /> : <ConfiguredRoot />;
}

function ConfiguredRoot() {
  const navigate = useNavigate();
  return (
    <AriaRouterProvider
      navigate={(to, options) => openPath(to, (route) => void navigate(route, options))}
      useHref={hrefOf}
    >
      <VenueConfigGate>
        <VenueSessionProvider>
          <VenueGate />
        </VenueSessionProvider>
      </VenueConfigGate>
    </AriaRouterProvider>
  );
}

/** Addresses are written as the real paths of the host (`/venue/…`, `/schedule/…`), so a link's href is its own. */
const hrefOf = (to: string) => to;

/** What the session read answered when it got no answer: the shared error state reads it as "can't reach". */
const CANT_REACH = { code: "unavailable" } as const;

/** Every route requires a session: a visitor with none goes to the console's sign-in and back. */
export function VenueGate() {
  const t = useT();
  const { status, retry } = useVenueSession();
  // The wall (`/venue/wall`) is the venue alone on a big screen: no shell, and no idle lock (it runs unattended; a
  // session locked elsewhere still shows the lock screen), as the console's KioskGate.
  const bare = useMatches().some(
    (m) => (m.handle as { bare?: boolean } | undefined)?.bare === true,
  );

  useEffect(() => {
    // A full-document load: the console is another build (ADR 0079 decision 4).
    if (status === "signed_out")
      window.location.replace(signInUrl(window.location.pathname, window.location.search));
  }, [status]);

  // The session lock (ui.md "Lock screen (console and Ops)"): locked here, in another tab or by the server.
  useSessionLock({
    store: sessionLock,
    ready: status === "ready",
    idle: !bare,
    readSession: () => identity.session(),
  });

  if (status === "outage")
    return (
      <div className="grid min-h-dvh place-items-center bg-background px-4">
        <ErrorState error={CANT_REACH} illustration="error" onRetry={retry} />
      </div>
    );
  if (status !== "ready")
    return <BootSplash academy={BOOT_ACADEMY} label={t("console.state.loading")} />;

  const page = (
    <Suspense fallback={<PageSkeleton />}>
      <VenueStrings>
        <Outlet />
      </VenueStrings>
    </Suspense>
  );

  return (
    // Nothing of Venue is mounted behind the lock screen: the shell and routes unmount.
    <LockGate lockScreen={<VenueLockScreen />} store={sessionLock}>
      <VenueTenancy>{bare ? page : <VenueShell>{page}</VenueShell>}</VenueTenancy>
    </LockGate>
  );
}

/** The route fallback: a calm band where the canvas will be. */
function PageSkeleton(): ReactNode {
  return (
    <div
      aria-hidden
      className="loading-delayed min-h-0 flex-1 animate-pulse bg-surface-secondary"
    />
  );
}

/** Route error boundary: a calm message instead of React Router's developer screen. */
export function RouteError() {
  const t = useT();
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  if (import.meta.env.DEV) console.error(error);
  return (
    <StatePage
      actions={
        // The console is another build: the way out is a document load.
        <Link className="font-semibold underline underline-offset-4" href={CONSOLE_HOME_PATH}>
          {t("console.routeError.back")}
        </Link>
      }
      body={notFound ? t("console.routeError.notFoundBody") : t("console.routeError.errorBody")}
      fullScreen
      illustration="error"
      role="alert"
      title={notFound ? t("console.planned.pageNotFound") : t("console.routeError.somethingWrong")}
    />
  );
}
