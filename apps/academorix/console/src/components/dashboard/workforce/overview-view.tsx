import type { WorkforceHoursLine } from "@academorix/api";
import { useWorkforceHoursToPay, useWorkforceInsight } from "@academorix/api/react";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { Chip } from "@heroui/react";
import { useSearchParams } from "react-router";

import { Kpi, KpiGroup } from "@/components/platform/kpi";
import { PageState } from "@/components/platform/page-states";
import { SummaryTable, type SummaryColumn } from "@/components/platform/summary-table";
import { useT } from "@/components/i18n/i18n";

import { formatDate, formatNumber } from "../datetime";
import { PageShell } from "../layout";
import { EnumCombobox } from "../pickers";
import { addDays, today, useHoursText, useStaffNames } from "./kit";

/*
 * Workforce → Overview (`/workforce`, R1-113 `WorkforceOverview`): a period's shifts, tasks,
 * checklists, hours and waiting requests (`GET /workforce/insight`), then hours to pay per person
 * (`GET /workforce/hours-to-pay`). HOURS ONLY: no rate or amount is read or shown here; payroll
 * turns hours into pay in Finance. The period is in the address (`?period=`).
 */

type Period = "week" | "fortnight" | "month";
const PERIODS: readonly Period[] = ["week", "fortnight", "month"];
const PERIOD_LABEL: Record<Period, AcademorixMessageKey> = {
  week: "console.workforce.period.week",
  fortnight: "console.workforce.period.fortnight",
  month: "console.workforce.period.month",
};

/** The period's first and last local dates, ending today. */
function rangeOf(period: Period, end: string): { from: string; to: string } {
  const days = period === "week" ? 7 : period === "fortnight" ? 14 : 30;
  return { from: addDays(end, -(days - 1)), to: end };
}

export function WorkforceOverviewView() {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const asked = params.get("period");
  const period: Period = PERIODS.includes(asked as Period) ? (asked as Period) : "week";
  const range = rangeOf(period, today());
  const insight = useWorkforceInsight(range);
  const hours = useWorkforceHoursToPay(range);
  const names = useStaffNames();
  const hoursText = useHoursText();
  const n = insight.data;
  const state = insight.isPending ? "loading" : insight.error ? "failed" : undefined;
  const percent = (v: number | null | undefined) =>
    v === null || v === undefined ? null : t("console.workforce.unit.percent", { value: v });

  const columns: SummaryColumn<WorkforceHoursLine>[] = [
    {
      id: "person",
      header: t("console.workforce.hours.col.person"),
      cell: (r) => names.get(r.staffId) ?? t("console.workforce.someone"),
    },
    {
      id: "worked",
      header: t("console.workforce.hours.col.worked"),
      align: "end",
      cell: (r) => hoursText(r.workedMinutes),
    },
    {
      id: "planned",
      header: t("console.workforce.hours.col.planned"),
      align: "end",
      cell: (r) => hoursText(r.scheduledMinutes),
    },
    {
      id: "overtime",
      header: t("console.workforce.hours.col.overtime"),
      align: "end",
      cell: (r) => hoursText(r.overtimeMinutes),
    },
    {
      id: "outside",
      header: t("console.workforce.hours.col.outside"),
      align: "end",
      cell: (r) => hoursText(r.outsideShiftMinutes),
    },
    {
      id: "days",
      header: t("console.workforce.hours.col.days"),
      align: "end",
      cell: (r) => formatNumber(r.daysWorked),
    },
    {
      id: "status",
      header: t("console.workforce.hours.col.status"),
      cell: (r) => (
        <Chip color={r.ready ? "success" : "warning"} size="sm" variant="soft">
          <Chip.Label>
            {r.ready
              ? t("console.workforce.hours.ready")
              : t("console.workforce.hours.open", { count: r.openEntries })}
          </Chip.Label>
        </Chip>
      ),
    },
  ];

  return (
    <PageShell
      description={t("console.workforce.overview.hint")}
      title={t("console.workforce.overview.title")}
      variant="list"
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="w-56">
            <EnumCombobox
              clearable={false}
              label={t("console.workforce.period")}
              options={PERIODS.map((p) => ({ id: p, label: t(PERIOD_LABEL[p]) }))}
              value={period}
              onChange={(v) =>
                setParams(
                  (p) => {
                    const out = new URLSearchParams(p);
                    if (v && v !== "week") out.set("period", v);
                    else out.delete("period");
                    return out;
                  },
                  { replace: true },
                )
              }
            />
          </div>
          <p className="type-small type-data text-muted">
            {t("console.workforce.overview.range", {
              from: formatDate(range.from),
              to: formatDate(range.to),
            })}
          </p>
        </div>

        <KpiGroup label={t("console.workforce.overview.kpis")}>
          <Kpi
            detail={
              n
                ? t("console.workforce.overview.shiftsDetail", {
                    open: n.shifts.open,
                    total: n.shifts.total - n.shifts.cancelled,
                  })
                : undefined
            }
            label={t("console.workforce.overview.filled")}
            state={state}
            value={percent(n?.shifts.filledPercent)}
            onRetry={() => void insight.refetch()}
          />
          <Kpi
            detail={
              n ? t("console.workforce.overview.overdue", { count: n.tasks.overdue }) : undefined
            }
            href="/workforce/tasks"
            label={t("console.workforce.overview.tasksDone")}
            state={state}
            tone={n && n.tasks.overdue > 0 ? "warning" : undefined}
            value={percent(n?.tasks.donePercent)}
            onRetry={() => void insight.refetch()}
          />
          <Kpi
            href="/workforce/checklists"
            label={t("console.workforce.overview.checklists")}
            state={state}
            value={
              n
                ? t("console.workforce.overview.ofTotal", {
                    done: n.checklists.complete,
                    total: n.checklists.total,
                  })
                : null
            }
            onRetry={() => void insight.refetch()}
          />
          <Kpi
            detail={
              n
                ? t("console.workforce.overview.overtime", {
                    hours: hoursText(n.hours.overtimeMinutes),
                  })
                : undefined
            }
            label={t("console.workforce.overview.worked")}
            state={state}
            value={n ? hoursText(n.hours.workedMinutes) : null}
            onRetry={() => void insight.refetch()}
          />
          <Kpi
            detail={
              n
                ? t("console.workforce.overview.requestsDetail", {
                    leave: n.requests.pendingLeave,
                    swaps: n.requests.pendingSwaps,
                  })
                : undefined
            }
            label={t("console.workforce.overview.waiting")}
            state={state}
            value={n ? formatNumber(n.requests.pendingLeave + n.requests.pendingSwaps) : null}
            onRetry={() => void insight.refetch()}
          />
        </KpiGroup>

        <section className="space-y-3">
          <div className="space-y-1">
            <h2 className="type-heading-sm">{t("console.workforce.hours.title")}</h2>
            <p className="type-small text-muted">{t("console.workforce.hours.hint")}</p>
          </div>
          <PageState
            count={hours.data ? hours.data.people.length : undefined}
            empty={{
              title: t("console.workforce.hours.empty"),
              why: t("console.workforce.hours.emptyHint"),
            }}
            error={hours.error}
            isPending={hours.isPending}
            label={t("console.workforce.hours.loading")}
            rows={4}
            onRetry={() => void hours.refetch()}
          >
            {hours.data ? (
              <SummaryTable
                caption={t("console.workforce.hours.title")}
                columns={columns}
                getRowId={(r) => r.staffId}
                rows={hours.data.people}
                totals={[
                  {
                    id: "worked",
                    label: t("console.workforce.hours.totalWorked"),
                    value: hoursText(hours.data.totals.workedMinutes),
                    tone: "strong",
                  },
                  {
                    id: "overtime",
                    label: t("console.workforce.hours.totalOvertime"),
                    value: hoursText(hours.data.totals.overtimeMinutes),
                  },
                  {
                    id: "ready",
                    label: t("console.workforce.hours.totalReady"),
                    value: t("console.workforce.overview.ofTotal", {
                      done: hours.data.totals.ready,
                      total: hours.data.totals.people,
                    }),
                  },
                ]}
              />
            ) : null}
          </PageState>
        </section>
      </div>
    </PageShell>
  );
}
