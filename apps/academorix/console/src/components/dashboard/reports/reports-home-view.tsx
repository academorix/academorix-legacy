import { Button } from "@heroui/react";
import type { ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { EmptyState } from "@/components/platform/empty-state";
import { useT } from "@/components/i18n/i18n";

import { PageShell, PageTabs, type PageTab } from "../layout";
import { useReportsCan } from "./kit";
import { ReportsCatalogue } from "./reports-catalogue";
import { ReportsExportsHistory } from "./reports-exports-history";
import { pickTab, tabAddress, tabsFor, type ReportTab } from "./reports-home-model";
import { ReportsOverview } from "./reports-overview";
import { ReportsSavedList } from "./reports-saved-list";
import { ScheduleReportsList } from "./schedule-reports-list";

/*
 * /reports (R1-76): Reports and exports, in tabs: the overview (the academy snapshot as KPI tiles),
 * the catalogue (finance reports closed for roles without `reports.finance`), saved reports,
 * scheduled email reports and, with `audit.view`, the exports history. The tab ids are an address
 * contract (the navigation links to `?tab=reports`, `?tab=saved`, `?tab=schedules`). /reports/schedules/new
 * and /:id open the schedule drawer (`ScheduleRoute`); one report is `ReportView`.
 */

export { ScheduleRoute } from "./schedule-reports-drawer";

export function ReportsHomeView() {
  const t = useT();
  const can = useReportsCan();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = pickTab(params.get("tab"), can);

  if (!can.view)
    return (
      <PageShell title={t("console.ops.reports.home.title")} variant="list">
        <EmptyState
          title={t("console.ops.reports.home.noAccess")}
          why={t("console.ops.reports.view.askOwner")}
        />
      </PageShell>
    );

  const label: Record<ReportTab, string> = {
    overview: t("console.ops.reports.home.tabOverview"),
    reports: t("console.ops.reports.home.tabs"),
    saved: t("console.ops.reports.home.tabSaved"),
    schedules: t("console.ops.reports.home.tabSchedules"),
    exports: t("console.ops.reports.home.tabExports"),
  };
  // Only the open tab's panel is built: a table owns the address, so two never mount together.
  const panel: Record<ReportTab, ReactNode> = {
    overview: <ReportsOverview />,
    reports: <ReportsCatalogue />,
    saved: <ReportsSavedList />,
    schedules: <ScheduleReportsList />,
    exports: <ReportsExportsHistory />,
  };
  const tabs: PageTab<ReportTab>[] = tabsFor(can).map((id) => ({
    id,
    label: label[id],
    content: id === tab ? panel[id] : undefined,
  }));

  return (
    <PageShell
      actions={
        tab === "schedules" && can.schedule ? (
          <Button size="sm" onPress={() => void navigate("/reports/schedules/new")}>
            {t("console.ops.reports.home.newSchedule")}
          </Button>
        ) : undefined
      }
      description={t("console.ops.reports.home.description")}
      title={t("console.ops.reports.home.title")}
      variant="list"
    >
      <PageTabs<ReportTab>
        ariaLabel={t("console.ops.reports.home.tabsLabel")}
        param={false}
        tabs={tabs}
        value={tab}
        onChange={(v) => setParams(tabAddress(v), { replace: true })}
      />
    </PageShell>
  );
}
