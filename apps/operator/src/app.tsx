import { isApiError } from "@academorix/api";
import { ApiProvider, useSupportSession } from "@academorix/api/react";
import { Toast, toast } from "@heroui/react";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createBrowserRouter, Navigate, Outlet, RouterProvider } from "react-router";

import { AppShell } from "./components/app-shell";
import { AuthFrame } from "./components/auth-frame";
import { BootSplash } from "./components/boot-splash";
import { IdleLock } from "./components/idle-lock";
import { StepUpDialog } from "./components/step-up-dialog";
import { accessOf, sessionEnd, type SessionEnd } from "./lib/access";
import { api, identity } from "./lib/backend";
import { OpsI18n, useI18n } from "./lib/i18n";
import { NAV_ITEMS } from "./lib/nav";
import { SESSION_KEY } from "./lib/session";
import { onOperatorSessionRefused } from "./lib/step-up";
import { AccessScreen } from "./screens/access";
import { AiFeedbackScreen } from "./screens/ai-feedback";
import { AiSpendScreen } from "./screens/ai-spend";
import { AnnouncementsScreen } from "./screens/announcements";
import { DashboardScreen } from "./screens/dashboard";
import { FlagsScreen } from "./screens/flags";
import { ForgotPasswordScreen } from "./screens/forgot-password";
import { HealthScreen } from "./screens/health";
import { HistoryScreen } from "./screens/history";
import { InvitesScreen } from "./screens/invites";
import { JobsScreen } from "./screens/jobs";
import { LeadsScreen } from "./screens/leads";
import { OperatorsScreen } from "./screens/operators";
import { PaymentsScreen } from "./screens/payments";
import { PricesScreen } from "./screens/prices";
import { ReleasesScreen } from "./screens/releases";
import { ResetPasswordScreen } from "./screens/reset-password";
import { SignIn } from "./screens/sign-in";
import { SubscriptionsScreen } from "./screens/subscriptions";
import { SupportScreen } from "./screens/support";
import { TenantDetailScreen } from "./screens/tenant-detail";
import { TenantsScreen } from "./screens/tenants";
import { TicketDetailScreen, TicketsScreen } from "./screens/tickets";
import { VerificationScreen } from "./screens/verification";
import { PoliciesScreen } from "./screens/website-policies";
import { TemplatesScreen } from "./screens/website-templates";
import { WordsScreen } from "./screens/website-words";
import { LoadError } from "./ui";

/*
 * The ops console (ADR-0015): signed in → operator gate (the server's Operator Flag + second
 * factor, `GET /support/session`) → the shell (sidebar, top bar) around the modules. The sections
 * and which items an operator sees live in `lib/nav.ts`; this file only maps each item to its
 * screen. Signed out, any address shows the sign-in in place, so a deep link survives it.
 */

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

/** Each navigation item's screen (the item itself — path, label, capability — is in `lib/nav.ts`). */
const SCREENS: Record<string, ReactNode> = {
  dashboard: <DashboardScreen />,
  tenants: <TenantsScreen />,
  leads: <LeadsScreen />,
  invites: <InvitesScreen />,
  subscriptions: <SubscriptionsScreen />,
  prices: <PricesScreen />,
  payments: <PaymentsScreen />,
  flags: <FlagsScreen />,
  releases: <ReleasesScreen />,
  announcements: <AnnouncementsScreen />,
  health: <HealthScreen />,
  jobs: <JobsScreen />,
  tickets: <TicketsScreen />,
  support: <SupportScreen />,
  verification: <VerificationScreen />,
  operators: <OperatorsScreen />,
  history: <HistoryScreen />,
  words: <WordsScreen />,
  templates: <TemplatesScreen />,
  policies: <PoliciesScreen />,
  aiSpend: <AiSpendScreen />,
  aiFeedback: <AiFeedbackScreen />,
};

/*
 * The Website screens (Ops > Website) load on demand: a screen's file only ships when it is
 * opened. Each is a stub or a finished screen in `screens/website/<name>.tsx`; the sidebar
 * items for them are in `lib/nav.ts`. The detail routes (a page, a promotion) sit below their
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
  // Words and Templates (academy-sites lane) are not routed until that lane delivers them; the
  // stubs `screens/website/words.tsx` and `templates.tsx` stay, and `lib/nav.ts` says the same.
  {
    path: "/website/activity",
    lazy: async () => ({
      Component: (await import("./screens/website/activity")).WebsiteActivityScreen,
    }),
  },
];

const router = createBrowserRouter([
  // Public: the password-reset journey (no session needed).
  { path: "/forgot-password", element: <ForgotPasswordScreen /> },
  { path: "/reset-password", element: <ResetPasswordScreen /> },
  {
    element: <Shell />,
    children: [
      { index: true, element: SCREENS["dashboard"] },
      // The eager screens; the Website items load lazily (`WEBSITE_ROUTES`).
      ...NAV_ITEMS.filter((i) => i.to !== "/" && SCREENS[i.id]).map((i) => ({
        path: i.to,
        element: SCREENS[i.id],
      })),
      ...WEBSITE_ROUTES,
      { path: "/tenants/:id", element: <TenantDetailScreen /> },
      { path: "/tickets/:id", element: <TicketDetailScreen /> },
      // The operator trail moved into Change history.
      { path: "/trail", element: <Navigate replace to="/history?source=trail" /> },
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
          <Toast.Provider placement="bottom end" />
        </OpsI18n>
      </ApiProvider>
    </QueryClientProvider>
  );
}

function Shell() {
  const qc = useQueryClient();
  const { t } = useI18n();
  const session = useQuery({ queryKey: SESSION_KEY, queryFn: () => identity.session() });
  const signedIn = Boolean(session.data);
  // How the last session in this tab ended: expired (gone on its own) or signed out by the person.
  const wasSignedIn = useRef(false);
  const signedOutByUser = useRef(false);
  const [end, setEnd] = useState<SessionEnd>(null);

  useEffect(() => {
    if (signedIn) {
      wasSignedIn.current = true;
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

  /** `expired`: the operator session passed its maximum age (the sign-in says "expired"). */
  async function signOut(expired = false) {
    try {
      await identity.signOut();
    } catch (e) {
      // Still signed in on the server: say so instead of pretending, and stay where we are.
      toast.danger(t("ops.signOut.failed"), {
        description: e instanceof Error ? e.message : undefined,
      });
      return;
    }
    signedOutByUser.current = !expired;
    qc.clear();
    void qc.invalidateQueries({ queryKey: SESSION_KEY });
  }

  if (session.isPending) return <BootSplash label={t("ops.state.loading")} />;
  if (session.isError)
    return (
      <AuthFrame>
        <LoadError onRetry={() => void session.refetch()} />
      </AuthFrame>
    );
  if (!session.data) return <SignIn end={end} onSignedIn={() => void qc.invalidateQueries()} />;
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

  const access = support.data ? accessOf(support.data) : null;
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

  if (support.isPending || unauthenticated) return <BootSplash label={t("ops.state.loading")} />;
  if (support.isError)
    return (
      <AuthFrame>
        <LoadError onRetry={() => void support.refetch()} />
      </AuthFrame>
    );
  if (access === "expired" || access === null) return <BootSplash label={t("ops.state.loading")} />;
  if (access !== "ready") return <AccessScreen access={access} onSignOut={onSignOut} />;
  const policy = support.data.operatorSession ?? null;
  return (
    <AppShell caps={support.data.capabilities} onSignOut={onSignOut}>
      {policy ? (
        <IdleLock expiresAt={policy.expiresAt} idleMinutes={policy.idleMinutes} onExpiry={reread} />
      ) : null}
      <Outlet />
    </AppShell>
  );
}
