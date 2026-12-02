import type {
  AuthorityBrand,
  OversightApi,
  OversightSession,
  SignInContext,
} from "@academorix/oversight-api";
import {
  noteSessionEnded,
  OversightApiProvider,
  refreshOversight,
  useSession,
  useSessionEndReason,
  useSignInContext,
} from "@academorix/oversight-api/react";
import { RouterProvider as AriaRouter } from "@heroui/react";
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  createBrowserRouter,
  Navigate,
  Outlet,
  RouterProvider,
  useLocation,
  useNavigate,
  useSearchParams,
  type RouteObject,
} from "react-router";

import { LocalizedAriaDefaults } from "./components/aria-defaults/aria-defaults";
import { AppShell } from "./components/app-shell/app-shell";
import { OversightConsoleKit } from "./components/academies-switch/console-kit-text";
import { LiveProvider } from "./components/live-feed/live-feed";
import { EnvironmentStrip } from "./components/environment-strip/environment-strip";
import { FailureHost } from "./components/failure-host/failure-host";
import { UpdateHost } from "./components/update-host/update-host";
import { OfflineStrip, useOfflineBanner } from "./components/offline-strip/offline-strip";
import { OfflineState } from "./components/stale-line/stale-line";
import { LoadError, Loading } from "./components/kit/kit";
import { PublicLayout } from "./components/public-layout/public-layout";
import { RouteError } from "./components/route-error/route-error";
import { SessionEndingNotice } from "./components/session-ending/session-ending";
import { StepUpHost } from "./components/step-up/step-up";
import { dataMode, setUnauthenticatedHandler } from "./functions/backend.function";
import { endedKey } from "./functions/auth-errors.function";
import { BrandProvider, useMode } from "./components/brand/brand";
import { useDemoGateLocked } from "./functions/demo-gate.function";
import { DRAWER_PARAM } from "./functions/drawer.function";
import { failureBus } from "./functions/failure-bus.function";
import { InspectorOutboxProvider } from "./components/inspector-outbox/inspector-outbox";
import { warmInspector } from "./functions/inspector-warm.function";
import { OversightI18n } from "./components/i18n/i18n";
import { isDemo } from "./functions/mode.function";
import { MUTATION_NETWORK_MODE, QUERY_NETWORK_MODE } from "./functions/network.function";
import { homeFor, NAV_ITEMS } from "./functions/nav.function";
import { NotifyRegion } from "./components/notify/notify";
import { useSessionContext } from "./functions/session.function";
import { NotAvailableScreen } from "./screens/not-available";
import { InvitationScreen } from "./screens/invitation";
import { AuthoritySignInScreen } from "./screens/sign-in";
import { SignedOutScreen } from "./screens/signed-out";
import { SsoConfirmedScreen } from "./screens/sso-confirmed";
import { UnknownHostScreen } from "./screens/unknown-host";

// Each section is its own chunk, so the sign-in page loads without the charts and the map.
const CommandCentreScreen = lazy(async () => ({
  default: (await import("./screens/command-centre")).CommandCentreScreen,
}));
const WallScreen = lazy(async () => ({
  default: (await import("./screens/command-centre")).WallScreen,
}));
const AcademiesScreen = lazy(async () => ({
  default: (await import("./screens/academies")).AcademiesScreen,
}));
const ApplicationsScreen = lazy(async () => ({
  default: (await import("./screens/applications")).ApplicationsScreen,
}));
const ApplicationScreen = lazy(async () => ({
  default: (await import("./screens/application")).ApplicationScreen,
}));
const AcademyScreen = lazy(async () => ({
  default: (await import("./screens/academy")).AcademyScreen,
}));
const InspectionsScreen = lazy(async () => ({
  default: (await import("./screens/inspections")).InspectionsScreen,
}));
const InspectionRouteScreen = lazy(async () => ({
  default: (await import("./screens/inspection-route")).InspectionRouteScreen,
}));
const VisitExceptionsScreen = lazy(async () => ({
  default: (await import("./screens/visit-exceptions")).VisitExceptionsScreen,
}));
const VisitTimesScreen = lazy(async () => ({
  default: (await import("./screens/visit-times")).VisitTimesScreen,
}));
const VisitReviewsScreen = lazy(async () => ({
  default: (await import("./screens/visit-reviews")).VisitReviewsScreen,
}));
const VisitChecklistScreen = lazy(async () => ({
  default: (await import("./screens/visit-checklist")).VisitChecklistScreen,
}));
const CorrectiveScreen = lazy(async () => ({
  default: (await import("./screens/corrective")).CorrectiveScreen,
}));
const InspectorLayout = lazy(async () => ({
  default: (await import("./screens/inspector")).InspectorLayout,
}));
const InspectorVisitsScreen = lazy(async () => ({
  default: (await import("./screens/inspector")).InspectorVisitsScreen,
}));
const InspectorFindingsScreen = lazy(async () => ({
  default: (await import("./screens/inspector")).InspectorFindingsScreen,
}));
const InspectorOutboxScreen = lazy(async () => ({
  default: (await import("./screens/inspector")).InspectorOutboxScreen,
}));
const InspectorAccountScreen = lazy(async () => ({
  default: (await import("./screens/inspector")).InspectorAccountScreen,
}));
const InspectorVisitScreen = lazy(async () => ({
  default: (await import("./screens/inspector-visit")).InspectorVisitScreen,
}));
const InspectorFindingScreen = lazy(async () => ({
  default: (await import("./screens/inspector-visit")).InspectorFindingScreen,
}));
const InspectorPhotoScreen = lazy(async () => ({
  default: (await import("./screens/inspector-visit")).InspectorPhotoScreen,
}));
const InspectorSignOffScreen = lazy(async () => ({
  default: (await import("./screens/inspector-visit")).InspectorSignOffScreen,
}));
const InspectorNoteScreen = lazy(async () => ({
  default: (await import("./screens/inspector-note")).InspectorNoteScreen,
}));
const CasesScreen = lazy(async () => ({
  default: (await import("./screens/cases")).CasesScreen,
}));
const CaseScreen = lazy(async () => ({ default: (await import("./screens/case")).CaseScreen }));
const AppealScreen = lazy(async () => ({
  default: (await import("./screens/appeal")).AppealScreen,
}));
const LadderScreen = lazy(async () => ({
  default: (await import("./screens/ladder")).LadderScreen,
}));
const SafeguardingScreen = lazy(async () => ({
  default: (await import("./screens/safeguarding")).SafeguardingScreen,
}));
const ParticipationScreen = lazy(async () => ({
  default: (await import("./screens/participation")).ParticipationScreen,
}));
const CallsScreen = lazy(async () => ({
  default: (await import("./screens/calls")).CallsScreen,
}));
const ReportsNoAccessScreen = lazy(async () => ({
  default: (await import("./screens/no-access")).ReportsNoAccessScreen,
}));
const ReferralScreen = lazy(async () => ({
  default: (await import("./screens/referral")).ReferralScreen,
}));
const ReportsScreen = lazy(async () => ({
  default: (await import("./screens/reports")).ReportsScreen,
}));
const MinisterReportScreen = lazy(async () => ({
  default: (await import("./screens/minister-report")).MinisterReportScreen,
}));
const ReportScreen = lazy(async () => ({
  default: (await import("./screens/report-view")).ReportScreen,
}));
const AuditorScreen = lazy(async () => ({
  default: (await import("./screens/auditor")).AuditorScreen,
}));
const StandardsScreen = lazy(async () => ({
  default: (await import("./screens/standards")).StandardsScreen,
}));
const StandardScreen = lazy(async () => ({
  default: (await import("./screens/standard")).StandardScreen,
}));
const RulebookScreen = lazy(async () => ({
  default: (await import("./screens/rulebook")).RulebookScreen,
}));
const EvidenceScreen = lazy(async () => ({
  default: (await import("./screens/evidence")).EvidenceScreen,
}));
const EvidenceReviewScreen = lazy(async () => ({
  default: (await import("./screens/evidence-review")).EvidenceReviewScreen,
}));
const RequestsScreen = lazy(async () => ({
  default: (await import("./screens/requests")).RequestsScreen,
}));
const RequestScreen = lazy(async () => ({
  default: (await import("./screens/request")).RequestScreen,
}));
const RequestViewScreen = lazy(async () => ({
  default: (await import("./screens/request-view")).RequestViewScreen,
}));
const ApprovalsScreen = lazy(async () => ({
  default: (await import("./screens/approvals")).ApprovalsScreen,
}));
const AssistantScreen = lazy(async () => ({
  default: (await import("./screens/assistant")).AssistantScreen,
}));
const RequestAccessScreen = lazy(async () => ({
  default: (await import("./screens/request-access")).RequestAccessScreen,
}));
const AccessInvitationScreen = lazy(async () => ({
  default: (await import("./screens/request-access")).AccessInvitationScreen,
}));

/*
 * The demo's own screens (VITE_OVERSIGHT_MODE=demo, `functions/mode.function.ts`): the invitation-code page, the sample
 * sign-in and the academy's side as a sample owner. Each is created only inside the `isDemo` branch, so a
 * production build drops the `lazy` call and the dynamic import with it: there is no chunk to load and no route
 * that names one (the routes below spread the same constants). Nothing else may import these files.
 */
const DemoAccessScreen = isDemo
  ? lazy(async () => ({ default: (await import("./screens/demo-access")).DemoAccessScreen }))
  : null;
const DemoSignInScreen = isDemo
  ? lazy(async () => ({ default: (await import("./screens/demo-sign-in")).SignInScreen }))
  : null;
const AcademySide = isDemo
  ? {
      Layout: lazy(async () => ({
        default: (await import("./components/academy-side-kit/academy-side-kit")).AcademySideLayout,
      })),
      Home: lazy(async () => ({
        default: (await import("./screens/academy-side-home")).AcademySideHomeScreen,
      })),
      Requirements: lazy(async () => ({
        default: (await import("./screens/academy-side-requirements"))
          .AcademySideRequirementsScreen,
      })),
      Share: lazy(async () => ({
        default: (await import("./screens/academy-side-share")).AcademySideShareScreen,
      })),
      Links: lazy(async () => ({
        default: (await import("./screens/academy-side-share")).AcademySideLinksScreen,
      })),
      Visits: lazy(async () => ({
        default: (await import("./screens/academy-side-visits")).AcademySideVisitsScreen,
      })),
      Findings: lazy(async () => ({
        default: (await import("./screens/academy-side-findings")).AcademySideFindingsScreen,
      })),
      Finding: lazy(async () => ({
        default: (await import("./screens/academy-side-findings")).AcademySideFindingScreen,
      })),
      Requests: lazy(async () => ({
        default: (await import("./screens/academy-side-requests")).AcademySideRequestsScreen,
      })),
      Request: lazy(async () => ({
        default: (await import("./screens/academy-side-requests")).AcademySideRequestScreen,
      })),
      Badge: lazy(async () => ({
        default: (await import("./screens/academy-side-requests")).AcademySideBadgeScreen,
      })),
      Handshake: lazy(async () => ({
        default: (await import("./screens/academy-side-handshake")).AcademySideHandshakeScreen,
      })),
    }
  : null;
const PortalApiScreen = lazy(async () => ({
  default: (await import("./screens/portal-api")).PortalApiScreen,
}));
const PublicRegisterScreen = lazy(async () => ({
  default: (await import("./screens/public-register")).PublicRegisterScreen,
}));
// The public page an academy off Academorix confirms an inspector on (no session; the token is in the fragment).
const PublicHandshakeScreen = lazy(async () => ({
  default: (await import("./screens/public-handshake")).PublicHandshakeScreen,
}));
const PublicAcademyScreen = lazy(async () => ({
  default: (await import("./screens/public-academy")).PublicAcademyScreen,
}));
const PortalHomeScreen = lazy(async () => ({
  default: (await import("./screens/portal-home")).PortalHomeScreen,
}));
const PortalCasesScreen = lazy(async () => ({
  default: (await import("./screens/portal-cases")).PortalCasesScreen,
}));
const PortalAppealScreen = lazy(async () => ({
  default: (await import("./screens/portal-appeal")).PortalAppealScreen,
}));
const PortalReportScreen = lazy(async () => ({
  default: (await import("./screens/portal-report")).PortalReportScreen,
}));
const GisRulesScreen = lazy(async () => ({
  default: (await import("./screens/gis-rules")).GisRulesScreen,
}));
const ScoreGuideScreen = lazy(async () => ({
  default: (await import("./screens/score-guide")).ScoreGuideScreen,
}));
const NationalScreen = lazy(async () => ({
  default: (await import("./screens/national")).NationalScreen,
}));
const CompareScreen = lazy(async () => ({
  default: (await import("./screens/compare")).CompareScreen,
}));
const AlertsScreen = lazy(async () => ({
  default: (await import("./screens/alerts")).AlertsScreen,
}));
const PilotSetupScreen = lazy(async () => ({
  default: (await import("./screens/pilot-setup")).PilotSetupScreen,
}));
const MapScreen = lazy(async () => ({ default: (await import("./screens/map")).MapScreen }));
const OverviewScreen = lazy(async () => ({
  default: (await import("./screens/overview")).OverviewScreen,
}));

/*
 * Academorix Oversight. The host's authority and its jurisdiction profile come first (public),
 * and with them the brand, the languages and the words. Then the session: signed out, any address
 * shows the sign-in in place, so a deep link survives it; signed in, the shell wraps the sections
 * the server granted. The wall is the one signed-in screen outside the shell.
 *
 * The public register and the academy portal sit above the gate: they need no session, have
 * their own layout and open light, while the officials' screens open dark.
 */

/*
 * One behaviour offline and for a refused write, for every screen (`functions/network.function.ts`, `functions/failure-bus.function.ts`):
 *   reads    pause while the browser is offline and run again by themselves when it returns; the screens
 *            say "waiting for a connection" or show how old their rows are
 *   writes   are never queued: a write with no network fails at once and says so (`FailureHost`), the
 *            person presses again, with the form's own idempotency key, when they are back
 *   a refused write reaches the failure bus before the screen's own `onError`: the app says what every
 *            screen says the same way (no connection, wait, not available) and hushes the screen's toast
 */
const queryClient = new QueryClient({
  mutationCache: new MutationCache({ onError: (error) => failureBus.failed(error) }),
  defaultOptions: {
    queries: { refetchOnWindowFocus: false, networkMode: QUERY_NETWORK_MODE },
    mutations: { networkMode: MUTATION_NETWORK_MODE },
  },
});

/**
 * The host the page is served on, without its port: the authority is the host's, never what a visitor
 * types (`GET /public/sign-in/context?host=`).
 */
const pageHost = () => window.location.hostname;

/**
 * The brand the public sign-in context gives (an accent and a crest, only once published): enough to
 * paint the sign-in page in the authority's colour. A session brings the whole brand (heading face
 * included) from the next answer.
 */
function brandOfContext(context: SignInContext | undefined): AuthorityBrand | null {
  if (!context || context.outcome !== "found") return null;
  const { brand, realm } = context;
  const accent = brand.accent;
  if (accent === null) return null;
  return {
    colour: accent,
    markInitials: realm.shortName.slice(0, 2).toUpperCase(),
    ...(brand.logoUrl
      ? { crest: { light: brand.logoUrl, dark: brand.logoDarkUrl ?? brand.logoUrl } }
      : {}),
    published: true,
    headingFont: "academorix-display",
  };
}

/**
 * The authority's look and words around everything: before sign-in the host's public context (brand,
 * languages), once signed in the session's own brand and whole profile.
 */
function Host({ children }: { children: ReactNode }) {
  const context = useSignInContext(pageHost());
  const session = useSession();
  const found = context.data?.outcome === "found" ? context.data : null;
  const brand = useMemo(
    () => session.data?.authority.brand ?? brandOfContext(context.data),
    [session.data, context.data],
  );
  return (
    <BrandProvider brand={brand}>
      <OversightI18n languages={found?.languages ?? null} profile={session.data?.profile ?? null}>
        <OversightConsoleKit>
          <LocalizedAriaDefaults />
          {children}
        </OversightConsoleKit>
      </OversightI18n>
    </BrandProvider>
  );
}

/**
 * Every link in the app is a React Aria link (HeroUI `Link`, the shared `Pressable`): this hands
 * them the router, so an address in the app changes the page without loading it again and stays
 * a real anchor (a new tab, a copied link).
 */
function Links() {
  const navigate = useNavigate();
  return (
    <AriaRouter navigate={(to) => void navigate(to)}>
      <Outlet />
    </AriaRouter>
  );
}

function Splash({ children }: { children: ReactNode }) {
  const offline = useOfflineBanner() !== null;
  return (
    <div className="flex min-h-screen flex-col">
      {offline ? <OfflineStrip /> : <EnvironmentStrip />}
      <div className="mx-auto w-full max-w-xl flex-1 px-6 py-16">{children}</div>
    </div>
  );
}

/** Signed out: the sign-in. Signed in: the session, handed to every screen below. */
function Gate() {
  const context = useSignInContext(pageHost());
  const session = useSession();
  // The demo's invitation-code gate; a production build has none and this is always false.
  const demoLocked = useDemoGateLocked();
  const { preferMode } = useMode();
  // Why the last session ended (a real server only), and whether this page ever had one.
  const endReason = useSessionEndReason();
  const [hadSession, setHadSession] = useState(false);
  if (session.data && !hadSession) setHadSession(true);
  // Officials' screens open dark unless the person chose a mode on this browser.
  useEffect(() => preferMode("dark"), [preferMode]);
  if (context.isError || session.isError)
    return (
      <Splash>
        <LoadError
          // The session's own failure is the one that says why (not available, no connection, a wait).
          error={session.error ?? context.error}
          onRetry={() => {
            void context.refetch();
            void session.refetch();
          }}
        />
      </Splash>
    );
  if (!context.data || session.isPending)
    return (
      <Splash>
        {/* No network at the very start: say so, never a skeleton that does not end. */}
        {context.fetchStatus === "paused" || session.fetchStatus === "paused" ? (
          <OfflineState
            onRetry={() => {
              void context.refetch();
              void session.refetch();
            }}
          />
        ) : (
          <Loading rows={4} />
        )}
      </Splash>
    );
  // The invitation-code gate is a demo flag: while it is locked the demo asks for its code first.
  if (!session.data && demoLocked && DemoAccessScreen)
    return (
      <Suspense fallback={<Loading rows={4} />}>
        <DemoAccessScreen />
      </Suspense>
    );
  // A host no authority serves is a state of the answer, not an error: the plain page says so.
  if (!session.data)
    return context.data.outcome !== "found" ? (
      <UnknownHostScreen />
    ) : dataMode === "http" || !DemoSignInScreen ? (
      // A real server: no password, no demo: the Worker's sign-in round trip (spec 7.8.2).
      <AuthoritySignInScreen context={context.data} ended={endedKey(endReason, hadSession)} />
    ) : (
      <Suspense fallback={<Loading rows={4} />}>
        <DemoSignInScreen context={context.data} />
      </Suspense>
    );
  // An official who makes visits keeps an outbox on this device for as long as the app is open: what they do
  // in a visit is written here first and sent in order (lib/inspector-outbox.tsx).
  return (
    <InspectorOutboxProvider session={session.data}>
      <Outlet context={session.data} />
    </InspectorOutboxProvider>
  );
}

// The record drawers (and the charts and figures inside them) load when an address first names a
// drawer, not with the shell (ui.md 5g.13): a page that never opens one never downloads them.
const EntityDrawers = lazy(async () => ({
  default: (await import("./components/entity-drawer/entity-drawer")).EntityDrawers,
}));

function DrawersWhenAsked() {
  const [params] = useSearchParams();
  const asked = params.has(DRAWER_PARAM);
  const [seen, setSeen] = useState(asked);
  if (asked && !seen) setSeen(true);
  return seen ? (
    <Suspense fallback={null}>
      <EntityDrawers />
    </Suspense>
  ) : null;
}

function InShell() {
  const session = useSessionContext();
  return (
    // The change feed and the surfaces' freshness are followed once, for the whole shell.
    <LiveProvider>
      <AppShell session={session}>
        <Outlet context={session} />
        <DrawersWhenAsked />
      </AppShell>
    </LiveProvider>
  );
}

/** A section's screen, or the first section the official may open when this one is not theirs. */
function Section({
  section,
  children,
}: {
  section: OversightSession["can"]["sections"][number];
  children: (session: OversightSession) => ReactNode;
}) {
  const session = useSessionContext();
  if (!session.can.sections.includes(section)) {
    // The call centre is told in words why Reports are not theirs (board CcReports).
    if (section === "reports" && session.can.sections.includes("calls"))
      return (
        <Suspense fallback={<Loading rows={4} />}>
          <ReportsNoAccessScreen />
        </Suspense>
      );
    const home = homeFor(session.can.sections);
    const mine = NAV_ITEMS.find((i) => i.section === section)?.to;
    return home === mine ? <NotAvailableScreen kind="forbidden" /> : <Navigate replace to={home} />;
  }
  return <Suspense fallback={<Loading rows={8} />}>{children(session)}</Suspense>;
}

/** A screen that answers every signed-in official itself (the server says what is theirs). */
function AnyOfficial({ children }: { children: (session: OversightSession) => ReactNode }) {
  const session = useSessionContext();
  return <Suspense fallback={<Loading rows={8} />}>{children(session)}</Suspense>;
}

/** The inspector app: its own frame and tab bar, outside the officials' shell. */
function InspectorHost() {
  const session = useSessionContext();
  useEffect(() => {
    if (typeof navigator !== "undefined" && navigator.onLine) void warmInspector();
  }, []);
  return (
    <Suspense fallback={<Loading rows={8} />}>
      <InspectorLayout session={session} />
    </Suspense>
  );
}

/** Dev only: throws while it draws, to see the error boundaries (never in a built app). */
function Throws({ stale = false }: { stale?: boolean }): never {
  throw stale
    ? new TypeError("Failed to fetch dynamically imported module: /assets/x.js")
    : new Error("A test fault");
}

/**
 * Every top-level section carries its own error element (`components/route-error/route-error.tsx`): a page that
 * throws, or a lazy chunk that does not arrive, replaces only that page and leaves the shell, the
 * rail and the open drawers where they are. The root's element below catches what the sections do
 * not (the shell, the gate, a public page).
 */
function guarded(routes: RouteObject[]): RouteObject[] {
  const section = <RouteError kind="section" />;
  return routes.map((r) => (r.errorElement ? r : { ...r, errorElement: section }));
}

/** An address that moved: the same query and fragment, the new path (`/beta/request` is `/request-access`). */
function Moved({ to }: { to: string }) {
  const { search, hash } = useLocation();
  return <Navigate replace to={{ pathname: to, search, hash }} />;
}

const router = createBrowserRouter([
  {
    element: <Links />,
    errorElement: <RouteError kind="app" />,
    children: [
      // Public pages of the sign-in (no session): where a sign-out or an unfinished sign-in lands, and
      // what an invitation link says.
      { path: "/signed-out", element: <SignedOutScreen /> },
      // The authority's provider comes back here after a single sign-on step-up (board
      // AuthRealmStates F), in the tab the confirmation opened: it tells the tab that asked.
      { path: "/sso-confirmed", element: <SsoConfirmedScreen /> },
      // ACA-2952 u5: the token in the fragment (`/invitation#token=…`); an older `/invitation/<token>`
      // is redirected by the Worker before this page loads, and moved here if reached in the app.
      { path: "/invitation", element: <InvitationScreen /> },
      { path: "/invitation/:token", element: <InvitationScreen /> },
      // Request access (neutral, both modes). The beta's own addresses still arrive here.
      {
        path: "/request-access",
        element: (
          <Suspense fallback={<Loading rows={4} />}>
            <RequestAccessScreen />
          </Suspense>
        ),
      },
      {
        path: "/request-access/invitation",
        element: (
          <Suspense fallback={<Loading rows={4} />}>
            <AccessInvitationScreen />
          </Suspense>
        ),
      },
      { path: "/beta/request", element: <Moved to="/request-access" /> },
      { path: "/beta/invitation", element: <Moved to="/request-access/invitation" /> },
      // The demo host's invitation-code page; a production build has none and sends the address home.
      {
        path: "/beta",
        element: DemoAccessScreen ? (
          <Suspense fallback={<Loading rows={4} />}>
            <DemoAccessScreen />
          </Suspense>
        ) : (
          <Moved to="/" />
        ),
      },
      // The academy's side as a sample owner: the demo only (a real academy signs in to its own console).
      ...(AcademySide
        ? [
            {
              path: "/academy-side",
              element: (
                <Suspense fallback={<Loading rows={6} />}>
                  <AcademySide.Layout />
                </Suspense>
              ),
              children: guarded([
                { index: true, element: <AcademySide.Home /> },
                { path: "requirements", element: <AcademySide.Requirements /> },
                { path: "share", element: <AcademySide.Share /> },
                { path: "links", element: <AcademySide.Links /> },
                { path: "visits", element: <AcademySide.Visits /> },
                { path: "findings", element: <AcademySide.Findings /> },
                { path: "findings/:findingId", element: <AcademySide.Finding /> },
                { path: "requests", element: <AcademySide.Requests /> },
                { path: "requests/:requestId", element: <AcademySide.Request /> },
                { path: "badge", element: <AcademySide.Badge /> },
                { path: "handshake", element: <AcademySide.Handshake /> },
              ]),
            },
          ]
        : []),
      // The handshake's public page: no session, no register chrome, never listed by a search engine.
      {
        path: "/confirm-visit",
        element: (
          <Suspense fallback={<Loading rows={4} />}>
            <PublicHandshakeScreen />
          </Suspense>
        ),
        errorElement: <RouteError kind="section" />,
      },
      {
        element: <PublicLayout kind="register" />,
        children: guarded([
          { path: "/register", element: <PublicRegisterScreen /> },
          { path: "/register/:slug", element: <PublicAcademyScreen /> },
        ]),
      },
      {
        element: <PublicLayout kind="portal" />,
        children: guarded([
          { path: "/portal", element: <PortalHomeScreen /> },
          { path: "/portal/report", element: <PortalReportScreen /> },
          { path: "/portal/cases", element: <PortalCasesScreen /> },
          { path: "/portal/cases/:caseId/appeal", element: <PortalAppealScreen /> },
          { path: "/portal/api", element: <PortalApiScreen /> },
        ]),
      },
      {
        element: <Gate />,
        children: [
          {
            path: "/wall",
            errorElement: <RouteError kind="section" />,
            element: <Section section="wall">{(s) => <WallScreen session={s} />}</Section>,
          },
          {
            path: "/inspector",
            element: <InspectorHost />,
            errorElement: <RouteError kind="section" />,
            children: [
              { index: true, element: <InspectorVisitsScreen /> },
              { path: "findings", element: <InspectorFindingsScreen /> },
              { path: "outbox", element: <InspectorOutboxScreen /> },
              { path: "note", element: <InspectorNoteScreen /> },
              { path: "account", element: <InspectorAccountScreen /> },
              { path: "visits/:inspectionId", element: <InspectorVisitScreen /> },
              { path: "visits/:inspectionId/finding", element: <InspectorFindingScreen /> },
              { path: "visits/:inspectionId/photo", element: <InspectorPhotoScreen /> },
              { path: "visits/:inspectionId/signoff", element: <InspectorSignOffScreen /> },
            ],
          },
          {
            element: <InShell />,
            children: guarded([
              {
                index: true,
                element: (
                  <Section section="wall">{(s) => <CommandCentreScreen session={s} />}</Section>
                ),
              },
              {
                path: "/overview",
                element: (
                  <Section section="overview">{(s) => <OverviewScreen session={s} />}</Section>
                ),
              },
              {
                path: "/national",
                element: (
                  <Section section="national">{(s) => <NationalScreen session={s} />}</Section>
                ),
              },
              {
                path: "/academies",
                element: (
                  <Section section="academies">{(s) => <AcademiesScreen session={s} />}</Section>
                ),
              },
              {
                path: "/academies/compare",
                element: (
                  <Section section="academies">{(s) => <CompareScreen session={s} />}</Section>
                ),
              },
              {
                path: "/academies/applications",
                element: (
                  <Section section="academies">{(s) => <ApplicationsScreen session={s} />}</Section>
                ),
              },
              {
                path: "/academies/applications/:applicationId",
                element: (
                  <Section section="academies">{(s) => <ApplicationScreen session={s} />}</Section>
                ),
              },
              {
                path: "/academies/:academyId/:tab?",
                element: (
                  <Section section="academies">{(s) => <AcademyScreen session={s} />}</Section>
                ),
              },
              {
                path: "/map",
                element: <Section section="map">{(s) => <MapScreen session={s} />}</Section>,
              },
              {
                path: "/alerts",
                element: <Section section="alerts">{(s) => <AlertsScreen session={s} />}</Section>,
              },
              {
                path: "/calls",
                element: <Section section="calls">{(s) => <CallsScreen session={s} />}</Section>,
              },
              {
                path: "/audit",
                element: <Section section="audit">{(s) => <AuditorScreen session={s} />}</Section>,
              },
              {
                path: "/standards",
                element: (
                  <Section section="standards">{(s) => <StandardsScreen session={s} />}</Section>
                ),
              },
              {
                // Board CcGisRules: the rules a map obeys, reached from the map's layers and Settings.
                path: "/standards/maps",
                element: <Section section="map">{(s) => <GisRulesScreen session={s} />}</Section>,
              },
              {
                path: "/standards/score",
                element: (
                  <Section section="academies">{(s) => <ScoreGuideScreen session={s} />}</Section>
                ),
              },
              {
                path: "/standards/publish",
                element: (
                  <Section section="standards">
                    {(s) => <StandardsScreen publishing session={s} />}
                  </Section>
                ),
              },
              {
                path: "/standards/:standardId",
                element: (
                  <Section section="standards">{(s) => <StandardScreen session={s} />}</Section>
                ),
              },
              {
                path: "/rulebook",
                element: (
                  <Section section="standards">{(s) => <RulebookScreen session={s} />}</Section>
                ),
              },
              {
                // Any official may open it: one without the reviewer role is told who reviews.
                path: "/evidence",
                element: <AnyOfficial>{(s) => <EvidenceScreen session={s} />}</AnyOfficial>,
              },
              {
                path: "/evidence/:itemId",
                element: <AnyOfficial>{(s) => <EvidenceReviewScreen session={s} />}</AnyOfficial>,
              },
              {
                path: "/inspections",
                element: (
                  <Section section="inspections">
                    {(s) => <InspectionsScreen session={s} />}
                  </Section>
                ),
              },
              {
                path: "/inspections/route",
                element: (
                  <Section section="inspections">
                    {(s) => <InspectionRouteScreen session={s} />}
                  </Section>
                ),
              },
              {
                path: "/inspections/exceptions",
                element: (
                  <Section section="inspections">
                    {(s) => <VisitExceptionsScreen session={s} />}
                  </Section>
                ),
              },
              {
                path: "/inspections/reviews",
                element: (
                  <Section section="inspections">
                    {(s) => <VisitReviewsScreen session={s} />}
                  </Section>
                ),
              },
              {
                path: "/inspections/time",
                element: (
                  <Section section="inspections">{(s) => <VisitTimesScreen session={s} />}</Section>
                ),
              },
              {
                path: "/inspections/:inspectionId/checklist",
                element: (
                  <Section section="inspections">
                    {(s) => <VisitChecklistScreen session={s} />}
                  </Section>
                ),
              },
              {
                path: "/corrective",
                element: (
                  <Section section="inspections">{(s) => <CorrectiveScreen session={s} />}</Section>
                ),
              },
              {
                path: "/corrective/:actionId",
                element: (
                  <Section section="inspections">{(s) => <CorrectiveScreen session={s} />}</Section>
                ),
              },
              {
                path: "/cases",
                element: <Section section="cases">{(s) => <CasesScreen session={s} />}</Section>,
              },
              {
                path: "/cases/ladder",
                element: <Section section="cases">{() => <LadderScreen />}</Section>,
              },
              {
                path: "/cases/:caseId",
                element: <Section section="cases">{(s) => <CaseScreen session={s} />}</Section>,
              },
              {
                // A committee member may open the appeal without the cases section: the server
                // answers who may see it.
                path: "/cases/:caseId/appeal",
                element: <AnyOfficial>{(s) => <AppealScreen session={s} />}</AnyOfficial>,
              },
              {
                path: "/safeguarding",
                element: (
                  <Section section="safeguarding">
                    {(s) => <SafeguardingScreen session={s} />}
                  </Section>
                ),
              },
              {
                path: "/safeguarding/referral",
                element: (
                  <Section section="safeguarding">{(s) => <ReferralScreen session={s} />}</Section>
                ),
              },
              {
                path: "/participation",
                element: (
                  <Section section="participation">
                    {(s) => <ParticipationScreen session={s} />}
                  </Section>
                ),
              },
              {
                path: "/reports",
                element: (
                  <Section section="reports">{(s) => <ReportsScreen session={s} />}</Section>
                ),
              },
              {
                path: "/reports/minister",
                element: (
                  <Section section="reports">{(s) => <MinisterReportScreen session={s} />}</Section>
                ),
              },
              {
                path: "/reports/:reportId",
                element: <Section section="reports">{(s) => <ReportScreen session={s} />}</Section>,
              },
              {
                path: "/requests",
                element: (
                  <Section section="requests">{(s) => <RequestsScreen session={s} />}</Section>
                ),
              },
              {
                path: "/requests/new",
                element: (
                  <Section section="requests">
                    {(s) => <RequestsScreen asking session={s} />}
                  </Section>
                ),
              },
              {
                path: "/requests/:requestId",
                element: (
                  <Section section="requests">{(s) => <RequestScreen session={s} />}</Section>
                ),
              },
              {
                path: "/requests/:requestId/view",
                element: (
                  <Section section="requests">{(s) => <RequestViewScreen session={s} />}</Section>
                ),
              },
              {
                path: "/approvals",
                element: (
                  <Section section="approvals">{(s) => <ApprovalsScreen session={s} />}</Section>
                ),
              },
              {
                path: "/pilot/setup/:step?",
                element: (
                  <Section section="settings">{(s) => <PilotSetupScreen session={s} />}</Section>
                ),
              },
              // The invitations are the fifth step of the set-up; the plan is a Settings section.
              { path: "/pilot/invite", element: <Navigate replace to="/pilot/setup/academies" /> },
              { path: "/pricing", element: <Navigate replace to="/?settings=plan" /> },
              {
                path: "/assistant",
                element: (
                  <Section section="assistant">{(s) => <AssistantScreen session={s} />}</Section>
                ),
              },
              { path: "*", element: <NotAvailableScreen kind="unknown" /> },
              // A development-only way to see the error boundaries (`/__error`, `/__error-chunk`).
              ...(import.meta.env.DEV
                ? [
                    { path: "/__error", element: <Throws /> },
                    { path: "/__error-chunk", element: <Throws stale /> },
                  ]
                : []),
            ]),
          },
        ],
      },
    ],
  },
]);

export function App({ api }: { api: OversightApi }) {
  // A 401 on any call (once per burst) means the session ended: ask for it again, the gate answers
  // "signed out" and the sign-in shows in place, on the address the person was on.
  useEffect(() => {
    setUnauthenticatedHandler((reason) => {
      noteSessionEnded(queryClient, reason);
      // The officials' session and the academy portal's are two roots: both are asked again.
      void refreshOversight(queryClient, ["session", "portal"]);
    });
    return () => setUnauthenticatedHandler(() => undefined);
  }, []);
  return (
    <QueryClientProvider client={queryClient}>
      <OversightApiProvider client={api}>
        <Host>
          <RouterProvider router={router} />
          <StepUpHost />
          <FailureHost />
          <UpdateHost router={router} />
          <SessionEndingNotice />
          <NotifyRegion />
        </Host>
      </OversightApiProvider>
    </QueryClientProvider>
  );
}
