import {
  createContext,
  lazy,
  Suspense,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { RouterProvider as AriaRouterProvider } from "react-aria-components";
import {
  isRouteErrorResponse,
  Link,
  Navigate,
  Outlet,
  useHref,
  useLocation,
  useNavigate,
  useRouteError,
  type NavigateOptions,
} from "react-router";

import { BootSplash } from "@/components/boot-splash/boot-splash";
import { ConfigGate, MemberConfigSync } from "@/components/config-gate/config-gate";
import { AssistantProvider } from "@/components/dashboard/assistant";
import { UiToolsProvider } from "@/components/platform/ui-tools/runner";
import { GuideHost } from "@/components/walkthroughs/guide-host";
import { GetStartedCard, PageHelpProvider } from "@/components/dashboard/help";
import { DesktopBridge } from "@/components/dashboard/desktop-menu-lazy";
import { ConsoleRefine } from "@/components/dashboard/refine";
import { RouteGate } from "@/components/dashboard/route-gate";
import { StatePage } from "@/components/platform/state-page";
import { ConsoleShell } from "@/components/dashboard/shell";
import { setMemoryScope } from "@/components/dashboard/crud";
import { FeedbackSettingsSync, PreferencesSync, TableLayoutSync } from "@/components/platform";
import { StripProvider } from "@/components/platform/shell/strip-state";
import { DesktopWelcomeGate } from "@/components/onboarding/desktop-welcome-gate";
import { WebWelcomeGate } from "@/components/onboarding/web-welcome-gate";
import { FamilyConsentGate } from "@/components/family-consent/family-consent-gate";
import { JourneyAutoOpen } from "@/components/onboarding/journey-gate";
import { SecondFactorPromptHost } from "@/components/security/second-factor-prompt";
import { FormSkeleton, KpiSkeleton, RowsSkeleton, SkeletonBlock } from "@/components/dashboard/ui";
import { ConsoleAnalytics } from "@/components/analytics/analytics";
import { useAuthAcademy } from "@/functions/auth-branding.function";
import { LocaleSync, useI18n, useT } from "@/components/i18n/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { CONFIG_ERROR } from "@/functions/config.function";
import { useConsoleActivityBeacon } from "@/functions/desk-idle.function";
import { signedOutTarget } from "@/functions/session-status.function";
import { reportError } from "@/functions/error-reporting.function";
import {
  clearDeviceStationSignOutNote,
  deviceStationOwner,
  heldFor,
  routeErrorEscape,
  stationRedirect,
} from "@/functions/kiosk-guard.function";
import { identity } from "@/functions/identity.function";
import {
  ConsoleSessionProvider,
  useConsoleSession,
} from "@/components/console-session/console-session";
import {
  SessionBootScreen,
  SessionOutage,
  useSessionBoot,
} from "@/components/console-session/session-outage";
import { startSessionBootLimit } from "@/functions/boot/session-boot.function";
import { useLiveModulesVersion } from "@/functions/remote-config.function";
import { BOOT_ACADEMY } from "@/functions/boot/boot-academy.function";
import { ConsoleTenancy } from "@/components/tenancy/tenancy";
import {
  useAppActivityPing,
  useFlag,
  useLockSession,
  useSessionLockState,
} from "@academorix/api/react";
import { useTenant } from "@academorix/tenancy";
import { clearAcademyBrand, storedBrandTenant } from "@/components/theme/theme";
import { ThemeSync } from "@/components/theme-sync/theme-sync";
import {
  CONSOLE_IDLE_LOCK_MINUTES,
  learnLockSession,
  LockGate,
  useClearSensitiveOnLock,
  useIdleLock,
  useLocked,
  useLockShortcut,
} from "@academorix/web-ui/lock";
import { useQueryClient } from "@tanstack/react-query";
import { ConsoleLockScreen } from "@/components/security/lock-screen";
import { StepUpPrompt } from "@/components/security/step-up-prompt";
import { sessionLock } from "@/functions/session-lock.function";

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

/** Root route: react-aria links navigate through React Router; the console session. */
export function AppRoot() {
  return CONFIG_ERROR ? <ConfigErrorScreen reason={CONFIG_ERROR} /> : <ConfiguredRoot />;
}

/**
 * While a check-in station is open on this device for the signed-in member and academy, every route
 * but the station and the sign-in pages is the station (review N3, P3). It sits at the root, so the
 * routes outside the console gate (`onboarding/*`, `invite/accept`, `handoff`, `custom-host`) are
 * held too. Where the session provider loads no member (sign-up, invite) the hold asks identity
 * who is signed in and matches the member alone, and renders nothing until it knows. The flag is
 * in this origin's storage, so another console host has none.
 */
function StationHold() {
  const { me } = useConsoleSession();
  const pathname = useLocation().pathname;
  const owner = deviceStationOwner();
  const loaded = me?.activeTenantId ? { userId: me.user.id, tenantId: me.activeTenantId } : null;
  // Where no member is loaded (sign-up, invite, custom-host) ask identity who is signed in, once;
  // nothing renders until that is known, so a page can't start its work while held (review S5).
  const [sessionUserId, setSessionUserId] = useState<string | null | undefined>(undefined);
  const needSession = owner !== null && loaded === null;
  // ACA-3022: the ask has the gates' time limit; past it the outage state (no link out on a station
  // device) instead of an endless loading screen. Still held: nothing renders until identity answers.
  const [ask, setAsk] = useState(0);
  const [stalledAsk, setStalledAsk] = useState<number | null>(null);
  useEffect(() => {
    if (!needSession) return;
    let live = true;
    const cancel = startSessionBootLimit(() => live && setStalledAsk(ask));
    void identity
      .session()
      .then((s) => live && setSessionUserId(s?.userId ?? null))
      .catch(() => live && setSessionUserId(null))
      .finally(cancel);
    return () => {
      live = false;
      cancel();
    };
  }, [needSession, ask]);
  if (needSession && sessionUserId === undefined)
    return stalledAsk === ask ? (
      <SessionOutage onRetry={() => setAsk((n) => n + 1)} reason="timeout" station />
    ) : (
      <FullScreenSpinner />
    );
  const held = heldFor(owner, { me: loaded, sessionUserId: sessionUserId ?? null })
    ? stationRedirect(pathname, true)
    : null;
  return held ? <Navigate replace to={held} /> : <Outlet />;
}

function ConfiguredRoot() {
  const navigate = useNavigate();
  return (
    // oxlint-disable-next-line react/hooks -- React Aria's RouterProvider takes the router's useHref hook as a prop, by design
    <AriaRouterProvider navigate={(to, options) => void navigate(to, options)} useHref={useHref}>
      <ConsoleAnalytics>
        {/* Remote config (spec 042): update / maintenance / offline before anything else. */}
        {/* Desktop app only: the first-run welcome, once per install, before sign-in. */}
        <DesktopWelcomeGate>
          <ConfigGate>
            <ConsoleSessionProvider>
              <StationHold />
              {/* Desktop app only: native menus, links opened in the app, updates. */}
              <DesktopBridge />
              {/* Row 20.7: the enrolment prompt a refused money moment opens. */}
              <SecondFactorPromptHost />
            </ConsoleSessionProvider>
          </ConfigGate>
        </DesktopWelcomeGate>
      </ConsoleAnalytics>
    </AriaRouterProvider>
  );
}

// The new console frame (R1-04, R1-05) is its own chunk, loaded only when `console.shell.v2` is on;
// the old shell stays in the entry chunk until the gate (R1-16) removes it.
const ConsoleShellV2 = lazy(() => import("@/components/platform/shell/console-shell-v2"));

function FullScreenSpinner({ label }: { label?: string }) {
  const t = useT();
  const welcome = new URLSearchParams(window.location.search).get("welcome") === "1";
  // One loading screen (W1): the same markup the page itself paints before React (index.html).
  return (
    <BootSplash
      academy={BOOT_ACADEMY}
      label={label ?? t("console.state.loading")}
      note={welcome ? t("boot.settingUp") : undefined}
    />
  );
}

/** Where a signed-out visitor goes, keeping the way back (spec 044 Requirement 9). */
function useSignedOutRedirect() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const { status, me, ended } = useConsoleSession();
  useEffect(() => {
    if (status !== "signed_out") return;
    // An expired / revoked session keeps the way back; a sign-out ends on sign-in (ui.md 5g.8).
    void navigate(signedOutTarget(ended, pathname, search), { replace: true });
  }, [status, ended, pathname, search, navigate]);
  return { status, me };
}

/**
 * The session lock (ui.md "Lock screen (console and Ops)"): locked here, in another tab, or by the
 * server. The moment it locks, sensitive caches go; an unlock (here or elsewhere) refetches the
 * page's reads. `idle`: the console's idle lock and ⌘L run here (not on the check-in station,
 * which keeps its own PIN lock). Returns whether the page is locked.
 */
function useSessionLock(ready: boolean, idle: boolean): boolean {
  const qc = useQueryClient();
  const locked = useLocked(sessionLock);
  useClearSensitiveOnLock(sessionLock, qc);
  useEffect(
    () =>
      sessionLock.subscribe(() => {
        if (!sessionLock.locked()) void qc.invalidateQueries();
      }),
    [qc],
  );
  // A lock made in this tab tells the server (the mutation hook adds the idempotency key).
  const { mutateAsync: lockOnServer } = useLockSession();
  useEffect(() => {
    sessionLock.bindServer((reason) => lockOnServer({ reason }));
    return () => sessionLock.bindServer(null);
  }, [lockOnServer]);
  // A signed-in tab names its session to the lock store, if it does not know it yet (ACA-2901).
  useEffect(() => {
    if (ready) void learnLockSession(sessionLock, () => identity.session());
  }, [ready]);
  // The page follows the server both ways (ACA-2901): locked locks every tab of this session; not
  // locked opens this tab, unless it has only just locked and the server may not know yet.
  const state = useSessionLockState(ready);
  const serverLocked = state.data?.locked;
  const answeredAt = state.dataUpdatedAt;
  useEffect(() => {
    // Every answer counts (`answeredAt`), not only a change: a tab opens on the next "not locked".
    if (serverLocked !== undefined && answeredAt > 0) sessionLock.followServer(serverLocked);
  }, [serverLocked, answeredAt]);
  useIdleLock(sessionLock, state.data?.idleLockMinutes ?? CONSOLE_IDLE_LOCK_MINUTES, ready && idle);
  useLockShortcut(sessionLock, ready && idle && !locked);
  return locked;
}

/** Every route except /sign-in requires a console session. */
export function ConsoleGate() {
  const t = useT();
  const { status, me } = useSignedOutRedirect();
  // A new Member Config module set re-renders the shell, nav and route gate (spec 042, 5.5).
  useLiveModulesVersion();
  // Console revamp: the new frame behind a flag (off in production until the gate).
  const shellV2 = useFlag("console.shell.v2");
  // The time this tab was last used, for the desk view's idle sign-out (spec 057 V.28).
  useConsoleActivityBeacon();
  useSessionLock(status === "ready", true);
  // ACA-3022: the session read failed without an answer or took too long: the outage state, not an
  // endless loading screen. A 401 still goes to sign-in (`useSignedOutRedirect`).
  const boot = useSessionBoot();
  // The station hold (review N3, P2, P3) is `StationHold`, at the root above every gate.
  // A ready session means someone signed in by hand: the station sign-out note is spent (R3).
  useEffect(() => {
    if (status === "ready") clearDeviceStationSignOutNote();
  }, [status]);

  // A stored brand that is not this session's academy (B signed in on the sign-in host and landed
  // here with A's record) is dropped; ThemeSync stores the right one.
  const activeTenant = me?.activeTenantId ?? null;
  useEffect(() => {
    if (status !== "ready" || !activeTenant) return;
    const stored = storedBrandTenant();
    if (stored && stored !== activeTenant) clearAcademyBrand();
  }, [status, activeTenant]);

  // Before any table mounts: saved views are keyed by user and academy (idempotent).
  setMemoryScope(me?.user.id ?? null, me?.activeTenantId ?? null);
  if (boot.kind !== "go")
    return (
      <SessionBootScreen
        boot={boot}
        wait={<FullScreenSpinner label={t("console.common.loading.console")} />}
      />
    );
  const routes = (
    <Suspense fallback={<PageSkeleton />}>
      {/* A role opens only its areas (a coach: their teams'); else a calm note. */}
      <RouteGate>
        <GetStartedCard />
        <Outlet />
      </RouteGate>
    </Suspense>
  );
  return (
    // Nothing of the console is mounted behind the lock screen: the shell and routes unmount.
    <LockGate lockScreen={<ConsoleLockScreen />} store={sessionLock}>
      {/* ACA-2769: "Confirm it's you" for any request refused with step_up_required. */}
      <StepUpPrompt />
      <ConsoleRefine>
        <MemberConfigSync
          key={me?.activeTenantId ?? "none"}
          tenantId={me?.activeTenantId ?? null}
        />
        <ConsoleTenancy>
          <AcademyTitle>
            {/* Spec 043: the academy theme + the member's appearance into the theme runtime. */}
            <ThemeSync />
            <PreferencesSync />
            <ActivityPing tenantId={me?.activeTenantId ?? null} />
            <TableLayoutSync userId={me?.user.id ?? null} tenantId={me?.activeTenantId ?? null} />
            <LocaleSync />
            {/* Ops' toast times and the member's "keep messages longer" (ui.md 5g.8). */}
            <FeedbackSettingsSync />
            {/*
              First-use family consent (owner decision 27 Nov 2026): a parent or guardian answers it
              before the console opens, and again when its version changes (the server's `blocking`).
            */}
            <FamilyConsentGate>
              <AssistantProvider>
                {/* ADR 0037: the runner for AI UI actions (live region, spotlight) and AI guides. */}
                <UiToolsProvider>
                  {/* Web only: the brand opening, silent, the first time a member opens the console. */}
                  <WebWelcomeGate />
                  <GuideHost />
                  {/* A new account's journey opens before the home screen (spec 045). */}
                  <JourneyAutoOpen />
                  {/* One page-help drawer for the console (PageHelp ⓘ, FieldHelp "Learn more"). */}
                  <PageHelpProvider>
                    {/* The app strip (and set-up mode), one decision per page visit: painted at once
                        from the answer kept on this device; only a first visit here waits (at most the
                        boot wait) behind the loading screen, so the frame paints with its strip in place. */}
                    <StripProvider
                      hold={<FullScreenSpinner label={t("console.common.loading.console")} />}
                    >
                      {shellV2 ? (
                        <Suspense fallback={<FullScreenSpinner />}>
                          <ConsoleShellV2>{routes}</ConsoleShellV2>
                        </Suspense>
                      ) : (
                        <ConsoleShell>{routes}</ConsoleShell>
                      )}
                    </StripProvider>
                  </PageHelpProvider>
                </UiToolsProvider>
              </AssistantProvider>
            </FamilyConsentGate>
          </AcademyTitle>
        </ConsoleTenancy>
      </ConsoleRefine>
    </LockGate>
  );
}

/**
 * The front-desk check-in station (backlog 3D.7): the console's session, academy theme, language
 * and route gate (role + module switch), but no shell: no nav, no assistant, no page help, so the
 * whole screen is the station and nothing on it leads elsewhere.
 */
export function KioskGate() {
  const { status, me } = useSignedOutRedirect();
  useLiveModulesVersion();
  // No `useConsoleActivityBeacon` here (review M3): people passing the station are not staff using
  // the console, so what happens on this screen must not keep a desk tab or window signed in.
  // The station keeps its own PIN lock; a session locked elsewhere still shows the lock screen.
  useSessionLock(status === "ready", false);
  // ACA-3022: the outage state after a failed or too-long session read; no link out on the station.
  const boot = useSessionBoot();
  if (boot.kind !== "go")
    return <SessionBootScreen boot={boot} station wait={<FullScreenSpinner />} />;
  return (
    <LockGate lockScreen={<ConsoleLockScreen />} store={sessionLock}>
      <ConsoleRefine>
        <MemberConfigSync
          key={me?.activeTenantId ?? "none"}
          tenantId={me?.activeTenantId ?? null}
        />
        <ConsoleTenancy>
          <AcademyTitle>
            <ThemeSync />
            <PreferencesSync />
            <LocaleSync />
            {/* Ops' toast times and the member's "keep messages longer" (ui.md 5g.8). */}
            <FeedbackSettingsSync />
            <Suspense fallback={<FullScreenSpinner />}>
              <RouteGate>
                <Outlet />
              </RouteGate>
            </Suspense>
          </AcademyTitle>
        </ConsoleTenancy>
      </ConsoleRefine>
    </LockGate>
  );
}

/** Tells the academy's activity record the console is open (ANALYTICS.md `comm.app_active_families`). */
function ActivityPing({ tenantId }: { tenantId: string | null }) {
  useAppActivityPing("console", !!tenantId);
  return null;
}

/**
 * The onboarding journeys (spec 045): signed in like the console, but full screen — no shell,
 * no tenancy chrome — so the first run reads as one focused flow. The session's tenancy is still
 * provided (ACA-2143), and may be empty for a member whose academy is not active yet.
 */
export function OnboardingGate() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const { status, me } = useConsoleSession();
  useEffect(() => {
    if (status === "signed_out")
      void navigate(`/sign-in?next=${encodeURIComponent(pathname + search)}`, { replace: true });
  }, [status, pathname, search, navigate]);
  // The same session lock as the console (idle and the shortcut included): a request refused with
  // `session_locked` is held until unlock (lib/live.ts), so a journey locked here, in another tab or
  // by the server shows the lock screen to unlock from instead of waiting on nothing.
  useSessionLock(status === "ready", true);
  // ACA-3022: the outage state after a failed or too-long session read, as on the console.
  const boot = useSessionBoot();
  if (boot.kind !== "go") return <SessionBootScreen boot={boot} wait={<FullScreenSpinner />} />;
  return (
    // Nothing of the journey is mounted behind the lock screen: its step unmounts.
    <LockGate lockScreen={<ConsoleLockScreen />} store={sessionLock}>
      {/*
        Map S15: the journeys are fed the same theme as the console. Without these two the theme
        runtime was unfed here, so "Academy colours" painted the sign-in page's brand or the
        baseline, and a choice made here was saved to the server but never reached the stored
        Member Config the dashboard starts from (it then overwrote the choice). Same components,
        same keys as ConsoleGate: nothing new is fetched, nothing about auth changes.
      */}
      <MemberConfigSync key={me?.activeTenantId ?? "none"} tenantId={me?.activeTenantId ?? null} />
      {/* A choice previewed in a step is saved by that step's Continue, not by the preview. */}
      <ThemeSync persist={false} />
      {/*
        ACA-2143: the journeys get the session's tenancy like the console (no switcher or other
        chrome), so a step may read the academy's scopes. A member invited a moment ago may have
        no active academy yet: the provider then holds no snapshot and its hooks answer "All",
        never a tenant picked here (AGENTS.md rule 10).
      */}
      <ConsoleTenancy>
        <Suspense fallback={<FullScreenSpinner />}>
          <Outlet />
        </Suspense>
      </ConsoleTenancy>
    </LockGate>
  );
}

/** The route fallback, shaped like the page that replaces it: a list (default), the home KPIs, or a form. */
export function PageSkeleton({ shape = "list" }: { shape?: "list" | "kpi" | "form" }) {
  return (
    <div className="loading-delayed space-y-6">
      <SkeletonBlock className="h-9 w-56 rounded-surface" />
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

/** The signed-in academy's name for the document title (spec 057 V.20); null outside the shell. */
const AcademyNameContext = createContext<string | null>(null);

function AcademyTitle({ children }: { children: ReactNode }) {
  const { tenant } = useTenant();
  return (
    <AcademyNameContext.Provider value={tenant?.name ?? null}>
      {children}
    </AcademyNameContext.Provider>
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
  // The session's academy; before sign-in, the workspace hint's academy (public bootstrap).
  const hinted = useAuthAcademy()?.name ?? null;
  const academy = useContext(AcademyNameContext) ?? hinted;
  return (
    <>
      {title ? (
        <title>
          {academy
            ? t("console.routeTitle.withAcademy", { page: t(title), academy })
            : t("console.routeTitle.withApp", { page: t(title) })}
        </title>
      ) : null}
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
  // The check-in station is family-facing: its way out of an error is its own lock screen, never
  // a link into the console (review H2). A full page load, so the station opens locked.
  const escape = routeErrorEscape(useLocation().pathname);
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  useEffect(() => {
    // A route response (404, a thrown Response) is an answer; anything else is a fault.
    if (!isRouteErrorResponse(error)) reportError(error, { area: "route" });
  }, [error]);
  if (import.meta.env.DEV) console.error(error);
  return (
    <StatePage
      actions={
        escape.station ? (
          <a className="font-semibold underline underline-offset-4" href={escape.to}>
            {t("console.routeError.backToStation")}
          </a>
        ) : (
          <Link className="font-semibold underline underline-offset-4" to={escape.to}>
            {t("console.routeError.back")}
          </Link>
        )
      }
      body={notFound ? t("console.routeError.notFoundBody") : t("console.routeError.errorBody")}
      fullScreen
      illustration="error"
      role="alert"
      title={notFound ? t("console.planned.pageNotFound") : t("console.routeError.somethingWrong")}
    />
  );
}
