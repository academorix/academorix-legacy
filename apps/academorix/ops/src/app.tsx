import { isApiError } from "@academorix/api";
import { ApiProvider, useLockOperatorSession, useSupportSession } from "@academorix/api/react";
import { notify, NotifyRegion } from "@academorix/ui/web";
import {
  LockGate,
  useClearSensitiveOnLock,
  useLocked,
  useLockShortcut,
} from "@academorix/web-ui/lock";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  createBrowserRouter,
  Navigate,
  Outlet,
  RouterProvider,
  useLocation,
  useNavigate,
} from "react-router";

import { AppShell } from "./components/app-shell/app-shell";
import { ReasonRuleProvider } from "./components/reason-rule/reason-rule";
import { AuthFrame } from "./components/auth-frame/auth-frame";
import { BootSplash } from "./components/boot-splash/boot-splash";
import {
  FeedbackSettingsBridge,
  NotifyLabelsBridge,
} from "./components/feedback-settings/feedback-settings";
import { IdleLock } from "./components/idle-lock/idle-lock";
import { RouteError } from "./components/route-error/route-error";
import { StepUpDialog } from "./components/step-up-dialog/step-up-dialog";
import { accessOf, sessionEnd, type SessionEnd } from "./functions/access.function";
import { useEnrolHold } from "./functions/enrol-hold";
import { api, identity, sessionLock } from "./functions/backend.function";
import { OpsI18n, useI18n } from "./components/i18n/i18n";
import { NAV_ITEMS } from "./functions/nav.function";
import {
  isLinkPath,
  LINK_PATH,
  SIGN_IN_PATH,
  takeLinkFragment,
} from "./functions/passwordless.function";
import { endSession, SESSION_KEY } from "./functions/session.function";
import { onOperatorSessionRefused } from "./functions/step-up.function";
import { AccessScreen } from "./screens/access";
import { OpsLockScreen } from "./screens/lock";
import { AiClientsScreen } from "./screens/ai-clients";
import { AiFeedbackScreen } from "./screens/ai-feedback";
import { AiSpendScreen } from "./screens/ai-spend";
import { VideoRunsScreen } from "./screens/video-runs";
import { AnnouncementsScreen } from "./screens/announcements";
import { MaintenanceScreen } from "./screens/maintenance";
import { StatusNoticeScreen } from "./screens/status-notice";
import { AssistantScreen } from "./screens/assistant";
import { CalculatorScreen } from "./screens/calculator";
import { DashboardScreen } from "./screens/dashboard";
import { FlagsScreen } from "./screens/flags";
import { HealthScreen } from "./screens/health";
import { HistoryScreen } from "./screens/history";
import { IncidentDetailScreen, IncidentsScreen } from "./screens/incidents";
import { InvitesScreen } from "./screens/invites";
import { JobsScreen } from "./screens/jobs";
import { LeadsScreen } from "./screens/leads";
import { RequirementsScreen } from "./screens/requirements";
import { NotificationCopyScreen } from "./screens/notification-copy";
import { OperatorsScreen } from "./screens/operators";
import { RecoveryRequestsScreen } from "./screens/recovery-requests";
import { PaymentsScreen } from "./screens/payments";
import { PlatformSettingsScreen } from "./screens/platform-settings";
import { StarterPoliciesScreen } from "./screens/starter-policies";
import { StepUpPolicyScreen } from "./screens/step-up-policy";
import { PricesScreen } from "./screens/prices";
import { ReleasesScreen } from "./screens/releases";
import { SalesPathScreen } from "./screens/sales-path";
import { SignIn } from "./screens/sign-in";
import { SignInLink } from "./screens/sign-in-link";
import { SubscriptionsScreen } from "./screens/subscriptions";
import { SupportScreen } from "./screens/support";
import { TenantDetailScreen } from "./screens/tenant-detail";
import { WorkbenchScreen } from "./screens/workbench";
import { ErasureScreen } from "./screens/erasure";
import { ProposalDetailScreen, ProposalsScreen } from "./screens/proposals";
import { TenantsScreen } from "./screens/tenants";
import { TourEditorScreen } from "./screens/tour-editor";
import { ToursScreen } from "./screens/tours";
import { TicketDetailScreen, TicketsScreen } from "./screens/tickets";
import { VerificationScreen } from "./screens/verification";
import { PoliciesScreen } from "./screens/website-policies";
import { TemplatesScreen } from "./screens/website-templates";
import { WordsScreen } from "./screens/website-words";
import { LoadError } from "./components/ui";

/*
 * The ops console (ADR-0015): signed in → operator gate (the server's Operator Flag + second
 * factor, `GET /support/session`) → the shell (sidebar, top bar) around the modules. The sections
 * and which items an operator sees live in `functions/nav.function.ts`; this file only maps each item to its
 * screen. Signed out, any address shows the sign-in in place, so a deep link survives it.
 */

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

/** Each navigation item's screen (the item itself — path, label, capability — is in `functions/nav.function.ts`). */
const SCREENS: Record<string, ReactNode> = {
  dashboard: <DashboardScreen />,
  tenants: <TenantsScreen />,
  leads: <LeadsScreen />,
  requirements: <RequirementsScreen />,
  salesPath: <SalesPathScreen />,
  invites: <InvitesScreen />,
  subscriptions: <SubscriptionsScreen />,
  prices: <PricesScreen />,
  calculator: <CalculatorScreen />,
  proposals: <ProposalsScreen />,
  payments: <PaymentsScreen />,
  flags: <FlagsScreen />,
  platformSettings: <PlatformSettingsScreen />,
  stepUpPolicy: <StepUpPolicyScreen />,
  starterPolicies: <StarterPoliciesScreen />,
  notificationCopy: <NotificationCopyScreen />,
  releases: <ReleasesScreen />,
  announcements: <AnnouncementsScreen />,
  tours: <ToursScreen />,
  health: <HealthScreen />,
  incidents: <IncidentsScreen />,
  maintenance: <MaintenanceScreen />,
  statusEmail: <StatusNoticeScreen />,
  jobs: <JobsScreen />,
  tickets: <TicketsScreen />,
  support: <SupportScreen />,
  verification: <VerificationScreen />,
  operators: <OperatorsScreen />,
  recoveryRequests: <RecoveryRequestsScreen />,
  history: <HistoryScreen />,
  words: <WordsScreen />,
  templates: <TemplatesScreen />,
  policies: <PoliciesScreen />,
  aiAssistant: <AssistantScreen />,
  aiSpend: <AiSpendScreen />,
  aiFeedback: <AiFeedbackScreen />,
  aiClients: <AiClientsScreen />,
  videoRuns: <VideoRunsScreen />,
};

/*
 * The Website screens (Ops > Website) load on demand: a screen's file only ships when it is
 * opened. Each is a stub or a finished screen in `screens/website/<name>.tsx`; the sidebar
 * items for them are in `functions/nav.function.ts`. The detail routes (a page, a promotion) sit below their
 * list; `/website/pages/*` takes the page's address as the rest of the path.
 */
const WEBSITE_ROUTES = [
  {
    path: "/website",
    lazy: async () => ({
      Component: (await import("./screens/website/overview")).WebsiteOverviewScreen,
    }),
  },
  {
    path: "/website/pages",
    lazy: async () => ({ Component: (await import("./screens/website/pages")).WebsitePagesScreen }),
  },
  {
    path: "/website/pages/*",
    lazy: async () => ({
      Component: (await import("./screens/website/page-detail")).WebsitePageDetailScreen,
    }),
  },
  {
    path: "/website/promotions",
    lazy: async () => ({
      Component: (await import("./screens/website/promotions")).WebsitePromotionsScreen,
    }),
  },
  {
    path: "/website/promotions/new",
    lazy: async () => ({
      Component: (await import("./screens/website/promotion-editor")).WebsitePromotionEditorScreen,
    }),
  },
  {
    path: "/website/promotions/:id",
    lazy: async () => ({
      Component: (await import("./screens/website/promotion-editor")).WebsitePromotionEditorScreen,
    }),
  },
  {
    path: "/website/approvals",
    lazy: async () => ({
      Component: (await import("./screens/website/approvals")).WebsiteApprovalsScreen,
    }),
  },
  {
    path: "/website/prices",
    lazy: async () => ({
      Component: (await import("./screens/website/prices")).WebsitePricesScreen,
    }),
  },
  {
    path: "/website/status",
    lazy: async () => ({
      Component: (await import("./screens/website/status")).WebsiteStatusScreen,
    }),
  },
  {
    path: "/website/providers",
    lazy: async () => ({
      Component: (await import("./screens/website/providers")).WebsiteProvidersScreen,
    }),
  },
  {
    path: "/website/structure",
    lazy: async () => ({
      Component: (await import("./screens/website/structure")).WebsiteStructureScreen,
    }),
  },
  {
    path: "/website/redirects",
    lazy: async () => ({
      Component: (await import("./screens/website/redirects")).WebsiteRedirectsScreen,
    }),
  },
  // Words, Templates and Policies (academy-sites lane) are routed by their nav items through `SCREENS`
  // (`screens/website-words.tsx`, `website-templates.tsx`, `website-policies.tsx`).
  {
    path: "/website/activity",
    lazy: async () => ({
      Component: (await import("./screens/website/activity")).WebsiteActivityScreen,
    }),
  },
];

// The sign-in email's link token (`/sign-in/link#t=…`) leaves the address bar and the history as
// the page loads, before the session is read: an error screen there never shows it (ACA-2432).
const linkFragment = takeLinkFragment(window.location, window.history);

const router = createBrowserRouter([
  {
    element: <Shell />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: SCREENS["dashboard"] },
      // The eager screens; the Website items load lazily (`WEBSITE_ROUTES`).
      ...NAV_ITEMS.filter((i) => i.to !== "/" && SCREENS[i.id]).map((i) => ({
        path: i.to,
        element: SCREENS[i.id],
      })),
      ...WEBSITE_ROUTES,
      { path: "/tenants/:id", element: <TenantDetailScreen /> },
      { path: "/tenants/:id/workbench", element: <WorkbenchScreen /> },
      { path: "/tenants/:id/erasure", element: <ErasureScreen /> },
      { path: "/tours/:id", element: <TourEditorScreen /> },
      { path: "/tickets/:id", element: <TicketDetailScreen /> },
      { path: "/incidents/:id", element: <IncidentDetailScreen /> },
      { path: "/proposals/:id", element: <ProposalDetailScreen /> },
      // The operator trail moved into Change history.
      { path: "/trail", element: <Navigate replace to="/history?source=trail" /> },
      // Signed out, every address shows the sign-in; signed in, the sign-in addresses lead home
      // (a link that was already used drops its `#t=` with the address).
      { path: SIGN_IN_PATH, element: <Navigate replace to="/" /> },
      { path: LINK_PATH, element: <Navigate replace to="/" /> },
      { path: "*", element: <Navigate replace to="/" /> },
    ],
  },
]);

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ApiProvider client={api}>
        <OpsI18n>
          <RouterProvider router={router} />
          <StepUpDialog />
          <NotifyLabelsBridge />
          <NotifyRegion />
        </OpsI18n>
      </ApiProvider>
    </QueryClientProvider>
  );
}

function Shell() {
  const qc = useQueryClient();
  const { t } = useI18n();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const session = useQuery({ queryKey: SESSION_KEY, queryFn: () => identity.session() });
  const signedIn = Boolean(session.data);
  // How the last session in this tab ended: expired (gone on its own) or signed out by the person.
  const wasSignedIn = useRef(false);
  const signedOutByUser = useRef(false);
  const [end, setEnd] = useState<SessionEnd>(null);

  useEffect(() => {
    if (signedIn) {
      wasSignedIn.current = true;
      // oxlint-disable-next-line react/set-state-in-effect -- the session answer decides how the last session ended; signing in again clears it (auth: logic left as it is)
      setEnd(null);
    } else if (!session.isPending && wasSignedIn.current) {
      setEnd(
        sessionEnd({
          wasSignedIn: true,
          signedOutByUser: signedOutByUser.current,
        }),
      );
      wasSignedIn.current = false;
      signedOutByUser.current = false;
    }
  }, [signedIn, session.isPending]);

  // The session lock follows this session (ACA-2901): another session starts unlocked, and none
  // (signed out) resets it. A failed read changes nothing (the error screen shows instead).
  const sessionId = session.data?.sessionId ?? null;
  const sessionKnown = !session.isPending && !session.isError;
  useEffect(() => {
    if (sessionKnown) sessionLock.setSession(sessionId);
  }, [sessionKnown, sessionId]);

  /**
   * Every sign-out (the menu, the gate, the lock screen) and the operator maximum age
   * (`expired`: the sign-in says "expired") end here (`functions/session.function.ts` `endSession`): the server
   * ends the session, the cache forgets it, and the page goes to the sign-in address.
   */
  async function signOut(expired = false) {
    signedOutByUser.current = !expired;
    const out = await endSession({
      signOut: () => identity.signOut(),
      cache: qc,
      toSignIn: () => {
        // The session lock ends with the session (ACA-2901): whoever signs in next starts unlocked.
        sessionLock.reset();
        void navigate(SIGN_IN_PATH, { replace: true });
      },
    });
    if (out === "ended") return;
    signedOutByUser.current = false;
    // Still signed in on the server: say so instead of pretending, and stay where we are.
    notify.danger(t("ops.signOut.failed"), {
      description: out.failed instanceof Error ? out.failed.message : undefined,
    });
  }

  if (session.isPending) return <BootSplash label={t("ops.state.loading")} />;
  if (session.isError)
    return (
      <AuthFrame>
        <LoadError onRetry={() => void session.refetch()} />
      </AuthFrame>
    );
  const signedInNow = () => void qc.invalidateQueries();
  if (!session.data)
    // The sign-in email's button lands on /sign-in/link#t=… (`screens/sign-in-link.tsx`).
    return isLinkPath(pathname) ? (
      <SignInLink end={end} fragment={linkFragment} onSignedIn={signedInNow} />
    ) : (
      <SignIn end={end} onSignedIn={signedInNow} />
    );
  return <OperatorGate onExpired={() => void signOut(true)} onSignOut={() => void signOut()} />;
}

function OperatorGate({
  onSignOut,
  onExpired,
}: {
  onSignOut: () => void;
  /** The operator session passed its maximum age: sign out, back to the sign-in. */
  onExpired: () => void;
}) {
  const qc = useQueryClient();
  const { t } = useI18n();
  const support = useSupportSession();
  const { refetch } = support;
  const reread = useCallback(() => void refetch(), [refetch]);

  // A request was refused as locked or expired before the session poll noticed: re-read now.
  useEffect(() => onOperatorSessionRefused(reread), [reread]);
  // The session lock (ui.md "Lock screen"): this tab, another Ops tab, or the server says so. The
  // moment it locks, sensitive caches go; a lock or unlock in another tab re-reads the session.
  const locked = useLocked(sessionLock);
  useClearSensitiveOnLock(sessionLock, qc);
  useEffect(() => sessionLock.subscribe(reread), [reread]);
  // A lock made in this tab tells the server (operator authority and the session, one call).
  const { mutateAsync: lockOnServer } = useLockOperatorSession();
  useEffect(() => {
    sessionLock.bindServer((reason) => lockOnServer(reason));
    return () => sessionLock.bindServer(null);
  }, [lockOnServer]);

  const access = support.data ? accessOf(support.data) : null;
  // ACA-2764: the operator-floor set-up holds the gate until its codes are saved (enrol-hold.ts).
  const enrolHold = useEnrolHold();
  // Past the operator maximum age the server refuses every operator route: end the session here
  // too, once, so the sign-in screen says why.
  const expired = access === "expired";
  const signedOutForExpiry = useRef(false);
  useEffect(() => {
    if (!expired || signedOutForExpiry.current) return;
    signedOutForExpiry.current = true;
    onExpired();
  }, [expired, onExpired]);

  // The session ended under us (it expired or was revoked): back to sign-in with a notice.
  const unauthenticated = support.isError && isApiError(support.error, "unauthenticated");
  useEffect(() => {
    if (unauthenticated) void qc.invalidateQueries({ queryKey: SESSION_KEY });
  }, [unauthenticated, qc]);

  // The server says locked (idle past the operator policy, or a lock from elsewhere): every tab
  // of this session shows the lock screen. The server says ready: this tab opens again, unless it
  // has only just locked and the server may not know yet (ACA-2901). ⌘L / Ctrl+L locks while Ops
  // is open.
  const answeredAt = support.dataUpdatedAt;
  useEffect(() => {
    // Every answer counts (`answeredAt`), not only a change: a tab opens on the next "ready".
    if (answeredAt === 0) return;
    if (access === "locked") sessionLock.followServer(true);
    else if (access === "ready") sessionLock.followServer(false);
  }, [access, answeredAt]);
  useLockShortcut(sessionLock, access === "ready" && !locked);

  if (support.isPending || unauthenticated) return <BootSplash label={t("ops.state.loading")} />;
  if (support.isError)
    return (
      <AuthFrame>
        <LoadError onRetry={() => void support.refetch()} />
      </AuthFrame>
    );
  if (access === "expired" || access === null) return <BootSplash label={t("ops.state.loading")} />;
  // Nothing of Ops is mounted behind the lock screen: the shell and its routes unmount (below, the
  // gate does the same the moment this tab or another one locks, before the server is re-read).
  if (access === "locked") return <OpsLockScreen onSignOut={onSignOut} />;
  if (access !== "ready") return <AccessScreen access={access} onSignOut={onSignOut} />;
  if (enrolHold) return <AccessScreen access="enrol_more" onSignOut={onSignOut} />;
  const policy = support.data.operatorSession ?? null;
  return (
    <LockGate lockScreen={<OpsLockScreen onSignOut={onSignOut} />} store={sessionLock}>
      <ReasonRuleProvider>
        <AppShell
          caps={support.data.capabilities}
          operatorName={support.data.self?.name ?? null}
          onSignOut={onSignOut}
        >
          {policy ? (
            <IdleLock
              expiresAt={policy.expiresAt}
              idleMinutes={policy.idleMinutes}
              onExpiry={reread}
            />
          ) : null}
          <FeedbackSettingsBridge />
          <Outlet />
        </AppShell>
      </ReasonRuleProvider>
    </LockGate>
  );
}
