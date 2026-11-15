import type {
  InspectionRow,
  InspectionsView,
  OversightSession,
  RiskLevel,
  RiskRow,
} from "@academorix/oversight-api";
import { useInspections, useRiskList } from "@academorix/oversight-api/react";
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  CircleExclamation,
  CircleInfo,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { Button } from "@heroui/react";
import { useSearchParams } from "react-router";

import { EntityLink } from "@/components/entity-link";
import { NoFiguresYet, useFirstFigures } from "@/components/first-run";
import {
  AsOfLine,
  PersonAvatar,
  Panel,
  QueryState,
  ToneChip,
  useFindingsText,
  VisitChip,
} from "@/components/kit";
import { ALL, ScopePicker } from "@/components/map-filters";
import { Picker } from "@/components/picker";
import { PlanInspectionSheet } from "@/components/plan-inspection-sheet";
import { useRouteSheet } from "@/lib/drawer";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useNames } from "@/lib/names";
import { useTextRef } from "@/lib/text-ref";

/*
 * The inspections calendar (design canvas, boards CcInspections and CcEntityDrawersP1): a month
 * of visits as an agenda, week by week and day by day, with the academies due by risk, what
 * needs sorting out and each inspector's load beside it. An unannounced visit still to come is
 * sent only to officials who plan: the server leaves it out for everyone else.
 */

const two = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`;
const utc = (day: string) => new Date(`${day}T00:00:00Z`);

/** The first and last day of a month ("2026-11"). */
function monthRange(month: string) {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return { from: `${month}-01`, to: iso(new Date(Date.UTC(y, m, 0))) };
}

function shiftMonth(month: string, by: number) {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}`;
}

/** The Monday of a day's week. */
function weekStart(day: string) {
  const d = utc(day);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return iso(d);
}

function groupByWeek(items: readonly InspectionRow[]) {
  const weeks = new Map<string, Map<string, InspectionRow[]>>();
  for (const item of items) {
    const week = weekStart(item.date);
    const days = weeks.get(week) ?? new Map<string, InspectionRow[]>();
    days.set(item.date, [...(days.get(item.date) ?? []), item]);
    weeks.set(week, days);
  }
  return [...weeks.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([week, days]) => ({
      week,
      days: [...days.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([day, visits]) => ({
          day,
          visits: [...visits].sort((a, b) => a.time.localeCompare(b.time)),
        })),
    }));
}

function Visit({ visit }: { visit: InspectionRow }) {
  const { t, td, text } = useI18n();
  const names = useNames();
  const findings = useFindingsText();
  return (
    <li className="grid grid-cols-[3.25rem_minmax(0,1fr)] gap-x-3 py-2.5 text-sm sm:grid-cols-[3.25rem_minmax(0,1fr)_auto] sm:items-center">
      <span className="font-semibold" dir="ltr">
        {visit.time}
      </span>
      <span className="min-w-0">
        <EntityLink className="font-semibold" entity={{ kind: "inspection", id: visit.id }}>
          {text(visit.academy.name)}
        </EntityLink>
        <span className="block text-xs text-muted">
          {[
            td(`oversight.visit.kind.${visit.kind}`, visit.kind),
            text(visit.branch.name),
            names.area(visit.branch.areaId),
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </span>
      <span className="col-start-2 mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 sm:col-start-3 sm:mt-0 sm:justify-end">
        <span className="inline-flex items-center gap-1.5 text-xs text-muted">
          <PersonAvatar person={visit.inspector} size="sm" />
          {text(visit.inspector.name)}
        </span>
        <VisitChip status={visit.status} />
        {visit.status === "done" ? (
          <span className="text-xs text-muted">{findings(visit.findings)}</span>
        ) : null}
        {visit.problem ? (
          <ToneChip
            icon={TriangleExclamation}
            label={t(`oversight.inspections.problem.${visit.problem}`)}
            tone="warning"
          />
        ) : null}
      </span>
    </li>
  );
}

function Agenda({
  view,
  firstRun,
  onPlan,
}: {
  view: InspectionsView;
  /** The authority's first days: nothing was ever planned (board CcFirstRun). */
  firstRun: boolean;
  /** Set where the official may plan a visit. */
  onPlan?: () => void;
}) {
  const { t } = useI18n();
  const { day, longDate, n } = useFmt();
  const weeks = groupByWeek(view.items);
  if (!weeks.length && firstRun)
    return (
      <EmptyState>
        <EmptyState.Header>
          <EmptyState.Title>{t("oversight.firstRun.agenda.title")}</EmptyState.Title>
          {onPlan ? (
            <EmptyState.Description>{t("oversight.firstRun.agenda.body")}</EmptyState.Description>
          ) : null}
        </EmptyState.Header>
        {onPlan ? (
          <EmptyState.Content>
            <Button size="sm" variant="primary" onPress={onPlan}>
              {t("oversight.plan.action")}
            </Button>
          </EmptyState.Content>
        ) : null}
      </EmptyState>
    );
  if (!weeks.length)
    return (
      <EmptyState>
        <EmptyState.Header>
          <EmptyState.Title>{t("oversight.inspections.empty.title")}</EmptyState.Title>
          <EmptyState.Description>{t("oversight.inspections.empty.body")}</EmptyState.Description>
        </EmptyState.Header>
      </EmptyState>
    );
  const thisWeek = weekStart(view.today);
  return (
    <div className="space-y-4">
      {weeks.map(({ week, days }) => {
        const count = days.reduce((sum, d) => sum + d.visits.length, 0);
        return (
          <Panel
            key={week}
            aside={
              <span className="text-sm text-muted">
                {t("oversight.inspections.weekCount", { count: n(count) })}
              </span>
            }
            title={
              week === thisWeek
                ? t("oversight.inspections.thisWeek")
                : t("oversight.inspections.week", { date: day(week) })
            }
          >
            <div className="space-y-4">
              {days.map((d) => (
                <section key={d.day}>
                  <h3 className="flex flex-wrap items-center gap-2 border-b border-separator pb-1.5 text-sm font-semibold">
                    {longDate(d.day)}
                    {d.day === view.today ? (
                      <ToneChip
                        icon={Calendar}
                        label={t("oversight.inspections.today")}
                        tone="accent"
                      />
                    ) : null}
                  </h3>
                  <ul className="divide-y divide-separator">
                    {d.visits.map((v) => (
                      <Visit key={v.id} visit={v} />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </Panel>
        );
      })}
    </div>
  );
}

const LEVEL: Record<
  RiskLevel,
  { tone: "danger" | "warning" | "default"; icon: typeof CircleInfo }
> = {
  high: { tone: "danger", icon: TriangleExclamation },
  medium: { tone: "warning", icon: CircleExclamation },
  low: { tone: "default", icon: CircleInfo },
};

function Risk({ rows, onPlan }: { rows: readonly RiskRow[]; onPlan: (academyId: string) => void }) {
  const { t, text } = useI18n();
  const { date } = useFmt();
  const sentence = useTextRef();
  if (!rows.length)
    return <p className="text-sm text-muted">{t("oversight.inspections.risk.empty")}</p>;
  return (
    <ul className="divide-y divide-separator">
      {rows.map((row) => (
        <li key={row.academy.id} className="space-y-1.5 py-3 text-sm first:pt-0 last:pb-0">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <EntityLink className="font-semibold" entity={{ kind: "academy", id: row.academy.id }}>
              {text(row.academy.name)}
            </EntityLink>
            <ToneChip
              icon={LEVEL[row.level].icon}
              label={t(`oversight.risk.level.${row.level}`)}
              tone={LEVEL[row.level].tone}
            />
          </div>
          <p>{row.reasons.map((r) => sentence("oversight.risk.", r)).join(" · ")}</p>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span>
              {row.lastInspected
                ? t("oversight.plan.lastVisit", { date: date(row.lastInspected) })
                : t("oversight.provisionalNote.never_inspected")}
            </span>
            {row.next ? (
              <EntityLink entity={{ kind: "inspection", id: row.next.id }}>
                {t("oversight.inspections.risk.next", {
                  date: date(row.next.date),
                  time: row.next.time,
                })}
              </EntityLink>
            ) : row.canPlan ? (
              <Button
                aria-label={t("oversight.inspections.risk.planFor", {
                  academy: text(row.academy.name),
                })}
                size="sm"
                variant="secondary"
                onPress={() => onPlan(row.academy.id)}
              >
                {t("oversight.inspections.risk.plan")}
              </Button>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

function Problems({ view }: { view: InspectionsView }) {
  const { t, text } = useI18n();
  const { date } = useFmt();
  if (!view.problems.length)
    return <p className="text-sm text-muted">{t("oversight.inspections.sort.none")}</p>;
  return (
    <ul className="divide-y divide-separator">
      {view.problems.map((p) => {
        const visits = view.items.filter((i) => p.inspectionIds.includes(i.id));
        return (
          <li
            key={`${p.kind}-${p.date}-${p.inspector.id}`}
            className="space-y-1.5 py-3 text-sm first:pt-0 last:pb-0"
          >
            <ToneChip
              icon={TriangleExclamation}
              label={t(`oversight.inspections.problem.${p.kind}`)}
              tone="warning"
            />
            <p>
              {t(`oversight.inspections.sort.${p.kind}`, {
                name: text(p.inspector.name),
                date: date(p.date),
                from: p.leave ? date(p.leave.from) : "",
                to: p.leave ? date(p.leave.to) : "",
              })}
            </p>
            <ul className="space-y-0.5 text-xs text-muted">
              {visits.map((v) => (
                <li key={v.id}>
                  <EntityLink entity={{ kind: "inspection", id: v.id }}>
                    <span dir="ltr">{v.time}</span> · {text(v.academy.name)}
                  </EntityLink>
                </li>
              ))}
            </ul>
          </li>
        );
      })}
    </ul>
  );
}

function Inspectors({ view }: { view: InspectionsView }) {
  const { t, text } = useI18n();
  const { day, list } = useFmt();
  const names = useNames();
  return (
    <ul className="divide-y divide-separator">
      {view.inspectors.map((i) => (
        <li
          key={i.inspector.id}
          className="flex items-start gap-2.5 py-2.5 text-sm first:pt-0 last:pb-0"
        >
          <PersonAvatar person={i.inspector} />
          <span className="min-w-0">
            <span className="block font-semibold">{text(i.inspector.name)}</span>
            <span className="block text-xs text-muted">
              {[
                list(i.officeIds.map((id) => names.office(id))),
                t("oversight.inspections.load", { count: i.visits }),
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
            <span className="mt-1 flex flex-wrap items-center gap-1.5">
              {i.onSiteNow ? <VisitChip status="on_site" /> : null}
              {i.leave.map((l) => (
                <span key={l.from} className="text-xs text-muted">
                  {t("oversight.inspections.leave", { from: day(l.from), to: day(l.to) })}
                </span>
              ))}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function InspectionsScreen({ session }: { session: OversightSession }) {
  const { t, text, format } = useI18n();
  const { n } = useFmt();
  const [params, setParams] = useSearchParams();
  const current = session.now.slice(0, 7);
  const month = /^\d{4}-\d{2}$/.test(params.get("month") ?? "") ? params.get("month")! : current;
  const scope = params.get("scope") ?? undefined;
  const inspectorId = params.get("inspector") ?? undefined;
  // The sheet is in the address: closed, open to choose an academy, or open for one academy.
  const routeSheet = useRouteSheet();
  const planning = routeSheet.sheet?.name === "plan-inspection" ? routeSheet.sheet : null;
  const plan = (academyId?: string) => routeSheet.open("plan-inspection", academyId);

  const set = (changes: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );

  const view = useInspections({
    ...monthRange(month),
    ...(scope ? { scope } : {}),
    ...(inspectorId ? { inspectorId } : {}),
  });
  const risk = useRiskList(scope ? { scope } : {});
  const firstFigures = useFirstFigures(session);
  const firstRun = session.setup !== null;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1 className="type-page-title">{t("oversight.nav.inspections")}</h1>
          <p className="max-w-3xl text-sm text-muted">{t("oversight.inspections.subtitle")}</p>
          {firstRun ? <NoFiguresYet /> : null}
        </div>
        {session.can.planInspections ? (
          <Button size="sm" variant="primary" onPress={() => plan()}>
            {t("oversight.plan.action")}
          </Button>
        ) : null}
      </header>

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex items-center gap-1">
          <Button
            isIconOnly
            aria-label={t("oversight.inspections.prevMonth")}
            size="sm"
            variant="secondary"
            onPress={() => set({ month: shiftMonth(month, -1) })}
          >
            <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
          </Button>
          <h2 className="type-section-title min-w-40 px-2 text-center">
            {format.date(`${month}-01`, { month: "long", year: "numeric" })}
          </h2>
          <Button
            isIconOnly
            aria-label={t("oversight.inspections.nextMonth")}
            size="sm"
            variant="secondary"
            onPress={() => set({ month: shiftMonth(month, 1) })}
          >
            <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
          </Button>
          {month !== current ? (
            <Button size="sm" variant="ghost" onPress={() => set({ month: null })}>
              {t("oversight.inspections.today")}
            </Button>
          ) : null}
        </div>
        <ScopePicker
          session={session}
          value={scope ?? ALL}
          onChange={(s) => set({ scope: s === ALL ? null : s })}
        />
        {view.data ? (
          <Picker
            className="w-56"
            label={t("oversight.drawer.inspection.inspector")}
            options={[
              { id: ALL, label: t("oversight.inspections.allInspectors") },
              ...view.data.inspectors.map((i) => ({
                id: i.inspector.id,
                label: text(i.inspector.name),
              })),
            ]}
            value={inspectorId ?? ALL}
            onChange={(id) => set({ inspector: id === null || id === ALL ? null : id })}
          />
        ) : null}
      </div>

      <QueryState query={view} rows={8}>
        {(data) => (
          <>
            <p className="text-sm text-muted">
              {t("oversight.inspections.summary", {
                total: n(data.summary.total),
                done: n(data.summary.done),
                today: n(data.summary.today),
                unannounced: n(data.summary.unannounced),
              })}
            </p>
            <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <Agenda
                firstRun={firstRun}
                view={data}
                onPlan={session.can.planInspections ? () => plan() : undefined}
              />
              <div className="space-y-4">
                <Panel title={t("oversight.inspections.risk.title")}>
                  {firstRun ? (
                    // The risk list is worked out from figures: there are none yet.
                    <div className="space-y-2">
                      <p className="text-sm text-muted">{t("oversight.firstRun.risk.body")}</p>
                      <AsOfLine at="">{firstFigures}</AsOfLine>
                    </div>
                  ) : (
                    <QueryState query={risk} rows={3}>
                      {(rows) => <Risk rows={rows} onPlan={plan} />}
                    </QueryState>
                  )}
                </Panel>
                <Panel
                  aside={
                    data.problems.length ? (
                      <span className="text-xl leading-none font-semibold">
                        {n(data.problems.length)}
                      </span>
                    ) : null
                  }
                  title={t("oversight.inspections.sort.title")}
                >
                  <Problems view={data} />
                </Panel>
                <Panel title={t("oversight.inspections.inspectors")}>
                  <Inspectors view={data} />
                </Panel>
              </div>
            </div>
          </>
        )}
      </QueryState>

      {planning !== null && session.can.planInspections ? (
        <PlanInspectionSheet academyId={planning.academyId} onClose={routeSheet.close} />
      ) : null}
    </div>
  );
}
