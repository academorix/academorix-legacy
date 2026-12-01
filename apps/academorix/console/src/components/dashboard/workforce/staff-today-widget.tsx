import { useAdminStaff, useWorkforceToday } from "@academorix/api/react";

import { EmptyState } from "@/components/platform/empty-state";
import { classifyError, stableCodeOf } from "@/components/platform/errors";
import { Kpi, KpiGroup, type KpiState } from "@/components/platform/kpi";
import { useI18n } from "@/components/i18n/i18n";

import { Panel } from "../ui";
import { MODULE_OFF_CODE, hoursOf, staffNames, staffTodaySummary } from "./staff-today-model";

/*
 * Staff today (W13, ACA-1358): who is in, who is late, shifts nobody holds, whether a first aider
 * is on site and the hours worked so far against the day's plan, from `GET /workforce/insight/today`.
 * The server decides what shows: it refuses a viewer without `workforce.view` (the tile says "no
 * access") and says when the academy has Workforce off (the widget says so instead of figures).
 * First aiders are a yes / no plus names from the staff list the viewer may already read; never a
 * credential detail. The board refreshes itself every minute.
 */

const failedState = (e: unknown): KpiState =>
  classifyError(e) === "permission" ? "no-access" : "failed";

export function StaffTodayWidget() {
  const { t, format } = useI18n();
  const q = useWorkforceToday();
  const staff = useAdminStaff();
  const title = t("console.home.workforce.today.title");

  if (q.isError && stableCodeOf(q.error) === MODULE_OFF_CODE)
    return (
      <Panel title={title}>
        <EmptyState
          className="py-6"
          title={t("console.home.workforce.today.off.title")}
          why={t("console.home.workforce.today.off.why")}
        />
      </Panel>
    );

  const s = q.data ? staffTodaySummary(q.data, staffNames(staff.data)) : null;
  const state: KpiState = q.isPending ? "loading" : q.isError ? failedState(q.error) : "ready";
  const retry = () => void q.refetch();
  const hours = (minutes: number) => format.number(hoursOf(minutes), { maximumFractionDigits: 1 });

  const aiderWord = s
    ? {
        yes: t("console.home.workforce.today.yes"),
        no: t("console.home.workforce.today.no"),
        unknown: t("console.home.workforce.today.unknown"),
        none: t("console.home.workforce.today.noLiveShift"),
      }[s.firstAider]
    : null;
  const aiderDetail = !s
    ? undefined
    : s.firstAider === "no"
      ? t("console.home.workforce.today.gaps", { count: s.venuesWithoutFirstAider })
      : s.firstAiderNames.length
        ? s.moreFirstAiders
          ? t("console.home.workforce.today.namesMore", {
              names: format.list(s.firstAiderNames),
              count: s.moreFirstAiders,
            })
          : t("console.home.workforce.today.names", { names: format.list(s.firstAiderNames) })
        : undefined;

  return (
    <Panel bodyClassName="pb-3" title={title}>
      <KpiGroup label={t("console.home.workforce.today.label")}>
        <Kpi
          detail={s ? t("console.home.workforce.today.inOf", { expected: s.expected }) : undefined}
          label={t("console.home.workforce.today.in")}
          state={state}
          value={s ? format.number(s.inCount) : null}
          onRetry={retry}
        />
        <Kpi
          label={t("console.home.workforce.today.late")}
          state={state}
          tone={s && s.lateCount > 0 ? "warning" : undefined}
          value={s ? format.number(s.lateCount) : null}
          onRetry={retry}
        />
        <Kpi
          label={t("console.home.workforce.today.empty")}
          state={state}
          tone={s && s.emptyShifts > 0 ? "warning" : undefined}
          value={s ? format.number(s.emptyShifts) : null}
          onRetry={retry}
        />
        <Kpi
          emptyNote={t("console.home.workforce.today.noPlan")}
          label={t("console.home.workforce.today.hours")}
          state={s && s.plannedMinutes === 0 ? "empty" : state}
          value={
            s
              ? t("console.home.workforce.today.hoursValue", {
                  worked: hours(s.workedMinutes),
                  planned: hours(s.plannedMinutes),
                })
              : null
          }
          onRetry={retry}
        />
        <Kpi
          detail={aiderDetail}
          label={t("console.home.workforce.today.firstAider")}
          state={state}
          tone={s?.firstAider === "yes" ? "success" : s?.firstAider === "no" ? "danger" : undefined}
          value={aiderWord}
          onRetry={retry}
        />
      </KpiGroup>
      {s?.partial ? (
        <p className="type-small m-0 pt-3 text-muted" role="status">
          {t("console.home.workforce.today.partial")}
        </p>
      ) : null}
    </Panel>
  );
}
