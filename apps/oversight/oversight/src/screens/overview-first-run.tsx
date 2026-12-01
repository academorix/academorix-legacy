import type { FirstRunView, OversightSession } from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import { useFirstRun, useRemindWaitingAcademies } from "@academorix/oversight-api/react";
import { Bell, Briefcase, Clock, Envelope, FileText, ListCheck } from "@gravity-ui/icons";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { Button } from "@heroui/react";
import type { ComponentType, ReactNode, SVGProps } from "react";
import { useNavigate } from "react-router";

import { NoFiguresYet, useFirstFigures } from "@/components/first-run/first-run";
import { QueryState } from "@/components/kit/kit";
import { KpiTile, KpiTiles } from "@/components/kpi/kpi";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";

/*
 * The overview on an authority's first day (design canvas, board CcFirstRun). No figure about
 * children exists yet, so none is drawn and none is asked for: the page shows how far the set-up
 * is (academies linked, the standards pack in force) and every queue's first-day state, with the
 * one thing that can be done from here: remind the academies that have not accepted.
 */

type Glyph = ComponentType<SVGProps<SVGSVGElement>>;

/** One queue on the first day: what will arrive in it, and what can be done now. */
function Queue({
  icon: Icon,
  title,
  children,
  action,
}: {
  icon: Glyph;
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <li className="rounded-surface bg-surface shadow-surface">
      <EmptyState className="items-start p-5 text-start">
        <EmptyState.Header className="items-start text-start">
          <EmptyState.Media variant="icon">
            <Icon aria-hidden className="size-5" />
          </EmptyState.Media>
          <EmptyState.Title>{title}</EmptyState.Title>
          <EmptyState.Description>{children}</EmptyState.Description>
        </EmptyState.Header>
        {action ? <EmptyState.Content className="items-start">{action}</EmptyState.Content> : null}
      </EmptyState>
    </li>
  );
}

function Waiting({ waiting }: { waiting: FirstRunView["waiting"] }) {
  const { t, text } = useI18n();
  const { day, list } = useFmt();
  const remind = useRemindWaitingAcademies();
  const send = () =>
    remind.mutate(
      {},
      {
        onSuccess: () => notify.success(t("oversight.firstRun.waiting.sent")),
        onError: (error) =>
          notify.error(
            isApiError(error, "failed_precondition") && error.reason === "already_reminded"
              ? t("oversight.firstRun.waiting.error.already_reminded")
              : isApiError(error, "permission_denied")
                ? t("oversight.firstRun.waiting.error.permission_denied")
                : t("oversight.firstRun.waiting.error.generic"),
          ),
      },
    );
  if (!waiting.academies.length)
    return (
      <Queue icon={Clock} title={t("oversight.firstRun.waiting.label")}>
        {t("oversight.firstRun.waiting.none")}
      </Queue>
    );
  return (
    <Queue
      action={
        waiting.canRemind ? (
          <Button isPending={remind.isPending} size="sm" variant="secondary" onPress={send}>
            {t("oversight.firstRun.waiting.remind")}
          </Button>
        ) : undefined
      }
      icon={Clock}
      title={t("oversight.firstRun.waiting.title", { count: waiting.academies.length })}
    >
      {t("oversight.firstRun.waiting.body", {
        date: day(waiting.invitedOn),
        names: list(waiting.academies.map((a) => text(a.name))),
      })}
      {waiting.reminded ? (
        <>
          {" "}
          {t("oversight.firstRun.waiting.reminded", {
            date: day(waiting.reminded.on),
            name: text(waiting.reminded.by.name),
          })}
        </>
      ) : null}
    </Queue>
  );
}

export function OverviewFirstRun({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const { n, day } = useFmt();
  const navigate = useNavigate();
  const view = useFirstRun();
  const firstFigures = useFirstFigures(session);
  const has = (section: OversightSession["can"]["sections"][number]) =>
    session.can.sections.includes(section);
  return (
    <div className="space-y-5">
      <header className="min-w-0 space-y-1">
        <h1 className="type-page-title">{t("oversight.overview.title")}</h1>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
          <span>
            {t("oversight.firstRun.subtitle", { authority: text(session.authority.name) })}
          </span>
          <NoFiguresYet />
        </p>
      </header>
      <QueryState query={view} rows={8}>
        {(d) => (
          <div className="space-y-4">
            <KpiTiles label={t("oversight.firstRun.kpis")}>
              <KpiTile
                hint={t("oversight.firstRun.kpi.linkedHint", {
                  invited: n(d.academies.invited),
                  waiting: n(d.academies.waiting),
                  onPortal: n(d.academies.onPortal),
                })}
                label={t("oversight.firstRun.kpi.linked")}
                value={n(d.academies.linked)}
              />
              <KpiTile
                hint={firstFigures}
                label={t("oversight.overview.kpi.athletes")}
                value={t("oversight.firstRun.noFigures")}
              />
              <KpiTile
                hint={t("oversight.firstRun.kpi.medianHint")}
                label={t("oversight.overview.kpi.median")}
                value={t("oversight.firstRun.noFigures")}
              />
              <KpiTile
                hint={t("oversight.firstRun.kpi.packHint", {
                  date: day(d.pack.publishedOn),
                  standards: d.pack.standards,
                })}
                label={t("oversight.firstRun.kpi.pack")}
                value={t("oversight.firstRun.kpi.packValue", { version: d.pack.version })}
              />
            </KpiTiles>
            <ul
              aria-label={t("oversight.firstRun.queues")}
              className="grid gap-4 md:grid-cols-2 xl:grid-cols-3"
            >
              {has("alerts") ? (
                <Queue icon={Bell} title={t("oversight.firstRun.alerts.title")}>
                  {t("oversight.firstRun.alerts.body")}
                </Queue>
              ) : null}
              {has("evidence") ? (
                <Queue icon={FileText} title={t("oversight.firstRun.evidence.title")}>
                  {t("oversight.firstRun.evidence.body", {
                    academies: d.evidence.academies,
                    requirements: n(d.evidence.requirementsEach),
                    date: day(d.evidence.dueFrom),
                  })}
                </Queue>
              ) : null}
              {has("inspections") ? (
                <Queue
                  action={
                    session.can.planInspections ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onPress={() => void navigate("/inspections?sheet=plan-inspection")}
                      >
                        {t("oversight.plan.action")}
                      </Button>
                    ) : undefined
                  }
                  icon={ListCheck}
                  title={t("oversight.firstRun.inspections.title")}
                >
                  {t("oversight.firstRun.inspections.body")}
                </Queue>
              ) : null}
              {has("cases") ? (
                <Queue icon={Briefcase} title={t("oversight.firstRun.cases.title")}>
                  {t("oversight.firstRun.cases.body")}
                </Queue>
              ) : null}
              {has("requests") ? (
                <Queue icon={Envelope} title={t("oversight.firstRun.requests.title")}>
                  {t("oversight.firstRun.requests.body")}
                </Queue>
              ) : null}
              <Waiting waiting={d.waiting} />
            </ul>
          </div>
        )}
      </QueryState>
    </div>
  );
}
