import { ApiProvider, useSupportSession } from "@academorix/api/react";
import { CircleInfo, ShieldKeyhole } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { createBrowserRouter, Navigate, NavLink, Outlet, RouterProvider } from "react-router";

import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

import { api, identity } from "./lib/backend";
import { OPS_LOCALES, OpsI18n, useI18n } from "./lib/i18n";
import { AnnouncementsScreen } from "./screens/announcements";
import { FlagsScreen } from "./screens/flags";
import { HealthScreen } from "./screens/health";
import { InvitesScreen } from "./screens/invites";
import { JobsScreen } from "./screens/jobs";
import { LeadsScreen } from "./screens/leads";
import { OperatorsScreen, TrailScreen } from "./screens/operators";
import { PaymentsScreen } from "./screens/payments";
import { PricesScreen } from "./screens/prices";
import { ReleasesScreen } from "./screens/releases";
import { SignIn } from "./screens/sign-in";
import { SubscriptionsScreen } from "./screens/subscriptions";
import { SupportScreen } from "./screens/support";
import { TenantDetailScreen } from "./screens/tenant-detail";
import { TenantsScreen } from "./screens/tenants";
import { TicketDetailScreen, TicketsScreen } from "./screens/tickets";
import { VerificationScreen } from "./screens/verification";
import { Loading } from "./ui";

/*
 * The ops console shell (ADR-0015): signed in → operator gate (the server's Operator Flag + second
 * factor, `GET /support/session`) → the modules. Only shipped modules appear in the nav.
 */

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

/** `cap`: the roster capability a module needs — presentation only, the server refuses anyway. */
const MODULES: readonly {
  to: string;
  key: AcademorixMessageKey;
  element: React.ReactNode;
  cap?: string;
}[] = [
  { to: "/tenants", key: "ops.nav.tenants", element: <TenantsScreen /> },
  { to: "/subscriptions", key: "ops.nav.subscriptions", element: <SubscriptionsScreen /> },
  { to: "/prices", key: "ops.nav.prices", element: <PricesScreen /> },
  { to: "/payments", key: "ops.nav.payments", element: <PaymentsScreen /> },
  { to: "/leads", key: "ops.nav.leads", element: <LeadsScreen /> },
  { to: "/invites", key: "ops.nav.invites", element: <InvitesScreen />, cap: "support" },
  { to: "/flags", key: "ops.nav.flags", element: <FlagsScreen /> },
  { to: "/releases", key: "ops.nav.releases", element: <ReleasesScreen /> },
  { to: "/announcements", key: "ops.nav.announcements", element: <AnnouncementsScreen /> },
  { to: "/tickets", key: "ops.nav.tickets", element: <TicketsScreen />, cap: "support" },
  { to: "/support", key: "ops.nav.support", element: <SupportScreen /> },
  { to: "/health", key: "ops.nav.health", element: <HealthScreen /> },
  { to: "/jobs", key: "ops.nav.jobs", element: <JobsScreen /> },
  { to: "/verification", key: "ops.nav.verification", element: <VerificationScreen /> },
  { to: "/operators", key: "ops.nav.operators", element: <OperatorsScreen />, cap: "roster" },
  { to: "/trail", key: "ops.nav.trail", element: <TrailScreen />, cap: "roster" },
];

const router = createBrowserRouter([
  {
    element: <Shell />,
    children: [
      { index: true, element: <Navigate replace to="/tenants" /> },
      ...MODULES.map((m) => ({ path: m.to, element: m.element })),
      { path: "/tenants/:id", element: <TenantDetailScreen /> },
      { path: "/tickets/:id", element: <TicketDetailScreen /> },
      { path: "*", element: <Navigate replace to="/tenants" /> },
    ],
  },
]);

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ApiProvider client={api}>
        <OpsI18n>
          <RouterProvider router={router} />
        </OpsI18n>
      </ApiProvider>
    </QueryClientProvider>
  );
}

const SESSION_KEY = ["ops", "identity"] as const;

function Shell() {
  const qc = useQueryClient();
  const session = useQuery({ queryKey: SESSION_KEY, queryFn: () => identity.session() });
  if (session.isPending) return <Loading />;
  if (!session.data) return <SignIn onSignedIn={() => void qc.invalidateQueries()} />;
  return <OperatorGate />;
}

function OperatorGate() {
  const { t } = useI18n();
  const support = useSupportSession();
  if (support.isPending) return <Loading />;
  const operator = support.data?.operator === true && !support.data.actingFor;
  const factor = operator && support.data?.operatorFactor === true;
  return (
    <Frame>
      {!operator ? (
        <Notice
          icon={<CircleInfo aria-hidden className="size-5 text-muted" />}
          title={t("ops.gate.notOperator")}
        />
      ) : !factor ? (
        <Notice
          body={t("ops.gate.factorBody")}
          icon={<ShieldKeyhole aria-hidden className="size-5 text-warning" />}
          title={t("ops.gate.factorRequired")}
        />
      ) : (
        <Outlet />
      )}
    </Frame>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  const { t, locale, setLocale } = useI18n();
  const qc = useQueryClient();
  const caps = useSupportSession().data?.capabilities ?? [];
  const modules = MODULES.filter((m) => !m.cap || caps.includes(m.cap));
  async function signOut() {
    await identity.signOut().catch(() => undefined);
    qc.clear();
    void qc.invalidateQueries({ queryKey: SESSION_KEY });
  }
  return (
    <div className="min-h-screen">
      <header className="border-b border-separator">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-4 px-4 py-3">
          <span className="font-heading text-lg font-extrabold uppercase">
            {t("ops.app.title")}
          </span>
          <nav aria-label={t("ops.nav.label")} className="flex flex-wrap gap-1">
            {modules.map((m) => (
              <NavLink
                key={m.to}
                className={({ isActive }) =>
                  `rounded px-3 py-1.5 text-sm ${isActive ? "bg-accent-soft font-semibold" : "text-muted hover:text-foreground"}`
                }
                to={m.to}
              >
                {t(m.key)}
              </NavLink>
            ))}
          </nav>
          <div className="ms-auto flex items-center gap-1">
            <div aria-label={t("ops.language")} className="flex gap-1" role="group">
              {OPS_LOCALES.map((l) => (
                <Button
                  key={l}
                  aria-pressed={locale === l}
                  size="sm"
                  variant={locale === l ? "secondary" : "ghost"}
                  onPress={() => setLocale(l)}
                >
                  {t(`ops.language.${l}`)}
                </Button>
              ))}
            </div>
            <Button size="sm" variant="tertiary" onPress={() => void signOut()}>
              {t("ops.signOut")}
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
    </div>
  );
}

function Notice({ icon, title, body }: { icon: React.ReactNode; title: string; body?: string }) {
  return (
    <div
      className="mx-auto flex max-w-2xl items-start gap-3 rounded-lg border border-separator px-4 py-4"
      role="status"
    >
      {icon}
      <div className="space-y-1">
        <p className="text-sm font-semibold">{title}</p>
        {body ? <p className="text-sm text-muted">{body}</p> : null}
      </div>
    </div>
  );
}
