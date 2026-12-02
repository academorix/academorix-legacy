import { CONSOLE_ROLE_KEYS } from "@academorix/iam";
import { useFlag, useLayoutOverview, useSavedReportSummary } from "@academorix/api/react";
import { Button } from "@heroui/react";
import { lazy, Suspense, useMemo } from "react";
import { Outlet, useNavigate, useParams } from "react-router";

import { ArrowLink } from "@/components/platform/arrow-link";
import { EmptyState } from "@/components/platform/empty-state";
import { Kpi, KpiGroup, KpiGroupSkeleton } from "@/components/platform/kpi";
import { buildRail } from "@/components/platform/shell/rail/rail-model";
import { SummaryTable, type SummaryColumn } from "@/components/platform/summary-table";
import { useI18n } from "@/components/i18n/i18n";

import { ResourceDrawer, RouteDrawer } from "../drawer";
import { RowsSkeleton } from "../ui";
import { SettingsCard, SettingsErrorNote, SettingsPage } from "./kit";
import {
  ARRANGE_HREF,
  DASHBOARDS_HREF,
  LAYOUT_PAGE_HREF,
  REPORTS_HREF,
  dashboardNameKey,
  layoutSummary,
  type LayoutRow,
} from "./layout-overview-model";
import { Gate } from "./tenant-pages";

/*
 * Academy settings › General › Layout (G5, ACA-1249; board console-direction SettingsLayoutOverview,
 * LightSettingsLayoutOverview, SettingsLayoutOverviewPhone): what the academy changed from the
 * standard console, as counts from the server, with where to customise each. Behind the
 * `console.layoutOverview` flag (off until an operator turns it on); the server refuses both reads
 * while it is off and to anyone without `settings.tenant.edit`, so the page relies on those answers
 * and never recomputes who may see it. The board's "API playground" card is out of scope (ACA-1251).
 * The Arrange screen (R1-24) opens as a route drawer over the page (`/settings/layout/arrange`,
 * `/settings/layout/arrange/<role>` for one role's default).
 */

const ArrangeScreen = lazy(() =>
  import("@/components/platform/shell/arrange").then((m) => ({ default: m.ArrangeScreen })),
);

const FLAG = "console.layoutOverview";

export function LayoutOverviewPage() {
  const { t } = useI18n();
  const title = t("settings.item.layout");
  return (
    <Gate title={title}>
      <SettingsPage
        description={t("console.settings.layout.description")}
        itemId="layout"
        title={title}
      >
        <LayoutOverviewBody />
        <Outlet />
      </SettingsPage>
    </Gate>
  );
}

function LayoutOverviewBody() {
  const { t, format } = useI18n();
  const navigate = useNavigate();
  const on = useFlag(FLAG);
  const overview = useLayoutOverview(on);
  const reports = useSavedReportSummary(on);
  // The standard rail, every page: what a role's saved order is compared with.
  const rail = useMemo(() => buildRail({ canOpen: () => true }), []);
  const summary = useMemo(
    () =>
      overview.data && reports.data
        ? layoutSummary(overview.data, reports.data.shared, rail)
        : null,
    [overview.data, reports.data, rail],
  );

  if (!on)
    return (
      <EmptyState
        title={t("console.settings.layout.off.title")}
        why={t("console.settings.layout.off.why")}
      />
    );

  const customise = (
    <SettingsCard
      action={
        <Button variant="primary" onPress={() => void navigate(ARRANGE_HREF)}>
          {t("console.settings.layout.customise")}
        </Button>
      }
      helper={t("console.settings.layout.customiseHelper")}
      title={t("console.settings.layout.customiseTitle")}
    />
  );

  const error = overview.error ?? reports.error;
  if (error)
    return (
      <>
        {customise}
        <SettingsErrorNote
          error={error}
          onRetry={() => {
            void overview.refetch();
            void reports.refetch();
          }}
        />
      </>
    );

  if (!summary)
    return (
      <>
        {customise}
        <KpiGroupSkeleton count={4} label={t("console.settings.layout.figures")} />
        <RowsSkeleton label={t("console.settings.layout.loading")} rows={4} />
      </>
    );

  const n = (v: number) => format.number(v);
  const dashboardNames = format.list(
    summary.dashboardIds.map((id) => t.dynamic(dashboardNameKey(id), id)),
  );
  const roleName = (role: string) => t.dynamic(`console.shell.role.${role}`, role);
  const where = (row: LayoutRow) =>
    row.kind === "academy"
      ? t("console.settings.layout.where.academy")
      : t("console.settings.layout.where.role", { role: roleName(row.role ?? "") });
  const whereNote = (row: LayoutRow) =>
    row.kind === "academy"
      ? t("console.settings.layout.where.academyNote")
      : t("console.settings.layout.where.roleNote", {
          hidden: row.hidden,
          moved: row.moved,
          topbar: row.topbar,
        });

  const columns: SummaryColumn<LayoutRow>[] = [
    {
      id: "where",
      header: t("console.settings.layout.col.where"),
      cell: (row) => (
        <div className="min-w-0">
          <p className="truncate font-semibold">{where(row)}</p>
          <p className="type-caption text-muted">{whereNote(row)}</p>
        </div>
      ),
    },
    {
      id: "views",
      header: t("console.settings.layout.col.views"),
      align: "end",
      cell: (row) => n(row.views),
    },
    {
      id: "dashboards",
      header: t("console.settings.layout.col.dashboards"),
      align: "end",
      cell: (row) => n(row.dashboards),
    },
    {
      id: "railItems",
      header: t("console.settings.layout.col.railItems"),
      align: "end",
      cell: (row) => n(row.railItems),
    },
    {
      id: "widgets",
      header: t("console.settings.layout.col.widgets"),
      align: "end",
      cell: (row) => n(row.widgets),
    },
    {
      id: "customise",
      header: <span className="sr-only">{t("console.settings.layout.col.customise")}</span>,
      align: "end",
      cell: (row) => (
        <ArrowLink size="caption" to={row.href}>
          {t("console.settings.layout.customiseRow", { where: where(row) })}
        </ArrowLink>
      ),
    },
  ];

  return (
    <>
      {customise}
      <KpiGroup label={t("console.settings.layout.figures")}>
        <Kpi
          detail={t("console.settings.layout.views.detail", { lists: summary.lists })}
          href={REPORTS_HREF}
          label={t("console.settings.layout.views.label")}
          value={n(summary.totals.views)}
        />
        <Kpi
          detail={
            summary.dashboardIds.length
              ? dashboardNames
              : t("console.settings.layout.dashboards.none")
          }
          href={DASHBOARDS_HREF}
          label={t("console.settings.layout.dashboards.label")}
          value={n(summary.totals.dashboards)}
        />
        <Kpi
          detail={t("console.settings.layout.rail.detail", {
            hidden: summary.hidden,
            moved: summary.moved,
          })}
          href={ARRANGE_HREF}
          label={t("console.settings.layout.rail.label")}
          value={n(summary.totals.railItems)}
        />
        <Kpi
          detail={t("console.settings.layout.widgets.detail", {
            dashboards: summary.widgetDashboards,
          })}
          href={DASHBOARDS_HREF}
          label={t("console.settings.layout.widgets.label")}
          value={n(summary.totals.widgets)}
        />
      </KpiGroup>
      <SettingsCard
        flush
        helper={t("console.settings.layout.changesHelper")}
        title={t("console.settings.layout.changesTitle")}
      >
        {summary.changed ? (
          <SummaryTable
            caption={t("console.settings.layout.changesTitle")}
            columns={columns}
            getRowId={(row) => row.id}
            rows={summary.rows}
            totals={[
              {
                id: "views",
                label: t("console.settings.layout.total.views"),
                value: n(summary.totals.views),
                tone: "muted",
              },
              {
                id: "dashboards",
                label: t("console.settings.layout.total.dashboards"),
                value: n(summary.totals.dashboards),
                tone: "muted",
              },
              {
                id: "railItems",
                label: t("console.settings.layout.total.railItems"),
                value: n(summary.totals.railItems),
                tone: "muted",
              },
              {
                id: "widgets",
                label: t("console.settings.layout.total.widgets"),
                value: n(summary.totals.widgets),
                tone: "muted",
              },
            ]}
          />
        ) : (
          <EmptyState
            className="py-8"
            title={t("console.settings.layout.none.title")}
            why={t("console.settings.layout.none.why")}
          />
        )}
      </SettingsCard>
    </>
  );
}

/** `/settings/layout/arrange` and `/settings/layout/arrange/:role`: the Arrange screen in a drawer. */
export function LayoutArrangeRoute() {
  const { t } = useI18n();
  const { role } = useParams();
  // Only a console role key picks a default; anything else opens on the caller's own role.
  const initialRole = CONSOLE_ROLE_KEYS.find((k) => k === role);
  const title = t("console.settings.layout.customiseTitle");
  return (
    <RouteDrawer ariaLabel={title} kind="layout-arrange" prev={LAYOUT_PAGE_HREF} size="lg">
      <ResourceDrawer cancelLabel={t("console.settings.layout.close")} title={title}>
        <Suspense fallback={<RowsSkeleton label={title} rows={6} />}>
          <ArrangeScreen initialRole={initialRole} />
        </Suspense>
      </ResourceDrawer>
    </RouteDrawer>
  );
}
