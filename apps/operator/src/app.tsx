import { isApiError } from "@academorix/api";
import { ApiProvider, useSupportSession } from "@academorix/api/react";
import { Toast, toast } from "@heroui/react";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createBrowserRouter, Navigate, Outlet, RouterProvider } from "react-router";

import { AppShell } from "./components/app-shell";
import { AuthFrame } from "./components/auth-frame";
import { BootSplash } from "./components/boot-splash";
import { accessOf, sessionEnd, type SessionEnd } from "./lib/access";
import { api, identity } from "./lib/backend";
import { OpsI18n, useI18n } from "./lib/i18n";
import { NAV_ITEMS } from "./lib/nav";
import { SESSION_KEY } from "./lib/session";
import { AccessScreen } from "./screens/access";
import { AiFeedbackScreen } from "./screens/ai-feedback";
import { AiSpendScreen } from "./screens/ai-spend";
import { AnnouncementsScreen } from "./screens/announcements";
import { DashboardScreen } from "./screens/dashboard";
import { FlagsScreen } from "./screens/flags";
import { ForgotPasswordScreen } from "./screens/forgot-password";
import { HealthScreen } from "./screens/health";
import { InvitesScreen } from "./screens/invites";
import { JobsScreen } from "./screens/jobs";
import { LeadsScreen } from "./screens/leads";
import { OperatorsScreen, TrailScreen } from "./screens/operators";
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
  trail: <TrailScreen />,
  aiSpend: <AiSpendScreen />,
  aiFeedback: <AiFeedbackScreen />,
};

const router = createBrowserRouter([
  // Public: the password-reset journey (no session needed).
  { path: "/forgot-password", element: <ForgotPasswordScreen /> },
  { path: "/reset-password", element: <ResetPasswordScreen /> },
  {
    element: <Shell />,
    children: [
      { index: true, element: SCREENS["dashboard"] },
      ...NAV_ITEMS.filter((i) => i.to !== "/").map((i) => ({
        path: i.to,
        element: SCREENS[i.id],
      })),
      { path: "/tenants/:id", element: <TenantDetailScreen /> },
      { path: "/tickets/:id", element: <TicketDetailScreen /> },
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

  async function signOut() {
    try {
      await identity.signOut();
    } catch (e) {
      // Still signed in on the server: say so instead of pretending, and stay where we are.
      toast.danger(t("ops.signOut.failed"), {
        description: e instanceof Error ? e.message : undefined,
      });
      return;
    }
    signedOutByUser.current = true;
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
  return <OperatorGate onSignOut={() => void signOut()} />;
}

function OperatorGate({ onSignOut }: { onSignOut: () => void }) {
  const qc = useQueryClient();
  const { t } = useI18n();
  const support = useSupportSession();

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
  const access = accessOf(support.data);
  if (access !== "ready") return <AccessScreen access={access} onSignOut={onSignOut} />;
  return (
    <AppShell caps={support.data.capabilities} onSignOut={onSignOut}>
      <Outlet />
    </AppShell>
  );
}
