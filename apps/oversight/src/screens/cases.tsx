import type { CaseRow, CaseStep, OversightSession } from "@academorix/oversight-api";
import { useCases, useRecordReportExport } from "@academorix/oversight-api/react";
import { Plus } from "@gravity-ui/icons";
import { Segment } from "@heroui-pro/react/segment";
import { Button, Tabs } from "@heroui/react";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import {
  CaseStepChip,
  DeadlineLine,
  GateChip,
  Ltr,
  OfficialLine,
  useCaseWords,
} from "@/components/case-kit";
import { CaseOpenSheet } from "@/components/case-open-sheet";
import { EntityLink } from "@/components/entity-link";
import { ALL, type ResourceFilter } from "@/components/kit-console/filters";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import {
  ResourceTable,
  type ResourceColumn,
  type RowAction,
} from "@/components/kit-console/resource-table";
import { useListPaging } from "@/components/kit-console/table-memory";
import { KpiTile, KpiTiles } from "@/components/kpi";
import { ActionLink } from "@/components/pressable";
import { useOffices } from "@/components/map-filters";
import { RECORD_LISTS, useDrawers, useRouteSheet } from "@/lib/drawer";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useNames } from "@/lib/names";
import { notify } from "@/lib/notify";
import { useTextRef } from "@/lib/text-ref";

/*
 * Cases (design canvas, board CcCases): every suspected breach from the first notice to
 * closure, with the figures of the head. A case never names a child; records about children are
 * reached only through a named record request.
 */

/** The tabs of board CcCases, each with its count; "open" is the one that has the step choice. */
const VIEWS = ["open", "appeals", "measures", "closed"] as const;
type View = (typeof VIEWS)[number];
/** What each tab asks the server for (`step`); "open" asks for the step chosen beside it. */
const VIEW_STEP: Record<Exclude<View, "open">, CaseStep> = {
  appeals: "appeal",
  measures: "measure",
  closed: "closed",
};
/** The step choice of the open tab: every open case, or the ones standing at one ladder step. */
const TAB_STEPS = ["notice", "warning", "fine_reference", "measure"] as const;
const ALL_TAB = "all";
/** `?owner=all`: every owner. Without it a person who owns cases sees their own, as the board does. */
const ANY_OWNER = "all";
/** The table's key: its saved layout, and the order a case's drawer steps through. */
const CASES_TABLE = RECORD_LISTS.case;
const rowId = (row: CaseRow) => row.id;

function useColumns(): ResourceColumn<CaseRow>[] {
  const { t, text } = useI18n();
  const { date } = useFmt();
  const names = useNames();
  const words = useCaseWords();
  const sentence = useTextRef();
  return [
    {
      id: "case",
      header: t("oversight.drawer.case.label"),
      isPrimary: true,
      cell: (row) => (
        <span className="block space-y-0.5">
          <EntityLink className="font-semibold" entity={{ kind: "case", id: row.id }}>
            <Ltr>{row.id}</Ltr>
          </EntityLink>
          <span className="block text-xs font-normal text-muted">
            {t("oversight.cases.opened", { date: date(row.opened) })}
          </span>
          <span className="block text-xs font-normal text-muted">{words.origin(row.origin)}</span>
        </span>
      ),
    },
    {
      id: "academy",
      header: t("oversight.drawer.academy.label"),
      cell: (row) => (
        <span className="block space-y-0.5">
          <EntityLink className="font-medium" entity={{ kind: "academy", id: row.academy.id }}>
            {text(row.academy.name)}
          </EntityLink>
          <span className="block text-xs text-muted">
            {row.place ? `${text(row.place)} · ` : ""}
            {names.office(row.officeId)}
          </span>
        </span>
      ),
    },
    {
      id: "standard",
      header: t("oversight.cases.col.standard"),
      cell: (row) => (
        <span className="flex min-w-44 flex-col items-start gap-1">
          <span>{words.standard(row.standardKey)}</span>
          {row.gate ? <GateChip /> : null}
        </span>
      ),
    },
    {
      id: "step",
      header: t("oversight.cases.col.step"),
      cell: (row) => (
        <span className="flex flex-col items-start gap-1">
          {row.ladderStep && row.ladderStep !== row.step ? (
            <CaseStepChip step={row.ladderStep} />
          ) : null}
          <CaseStepChip step={row.step} />
          {row.measure ? (
            <span className="text-xs text-muted">{words.measure(row.measure)}</span>
          ) : null}
          {row.appeal ? (
            <span className="text-xs text-muted">
              {t(`oversight.cases.appeal.${row.appeal.status}`)}
            </span>
          ) : null}
        </span>
      ),
    },
    {
      id: "deadline",
      header: t("oversight.cases.col.deadline"),
      cell: (row) => (
        <span className="block space-y-0.5">
          {row.nextDeadline ? (
            <DeadlineLine deadline={row.nextDeadline} />
          ) : (
            <span className="text-muted">{t("oversight.case.noDeadline")}</span>
          )}
          {row.note ? (
            <span className="block text-xs text-muted">
              {sentence("oversight.caseNote.", row.note)}
            </span>
          ) : null}
        </span>
      ),
    },
    {
      id: "owner",
      header: t("oversight.cases.col.owner"),
      cell: (row) => <OfficialLine official={row.owner} />,
    },
  ];
}

export function CasesScreen({ session }: { session: OversightSession }) {
  const { t, td, text } = useI18n();
  const { n } = useFmt();
  const navigate = useNavigate();
  const drawers = useDrawers();
  const [params, setParams] = useSearchParams();
  const view: View = VIEWS.find((v) => v === params.get("view")) ?? "open";
  const laddered = TAB_STEPS.find((x) => x === params.get("step"));
  const step: CaseStep | undefined = view === "open" ? laddered : VIEW_STEP[view];
  const scope = params.get("scope") ?? undefined;
  const q = params.get("q") ?? "";
  // The board opens on "Open cases you own": the owner chip shows it and can be removed.
  const ownerParam = params.get("owner");
  const ownerId =
    ownerParam === ANY_OWNER
      ? undefined
      : (ownerParam ?? (session.can.issueCaseSteps ? session.official.id : undefined));
  const record = useRecordReportExport();
  const routeSheet = useRouteSheet();
  const opening = routeSheet.sheet?.name === "open-case";
  const columns = useColumns();
  const offices = useOffices(session);
  // "Show more" asks for a longer first page of the same list; a changed filter starts over.
  const paging = useListPaging(CASES_TABLE);
  const set = (changes: Record<string, string | null>) => {
    paging.reset();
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
  };

  // Typing searches after a short pause; the address keeps the words.
  const [typed, setTyped] = useState(q);
  useEffect(() => {
    if (typed === q) return;
    const timer = setTimeout(() => set({ q: typed.trim() || null }), 250);
    return () => clearTimeout(timer);
    // `set` is new each render; the pause depends only on what was typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typed, q]);

  const cases = useCases({
    ...(q ? { search: q } : {}),
    ...(step ? { step } : {}),
    ...(scope ? { scope } : {}),
    ...(ownerId ? { ownerId } : {}),
    limit: paging.limit,
  });
  const s = cases.data?.summary;
  // The owners to choose from: whoever owns a case in view (read without the owner filter, so the
  // choice does not shrink to the one chosen), and the signed-in official first.
  const everyone = useCases({ ...(scope ? { scope } : {}), limit: 100 });
  const owners = new Map<string, string>([[session.official.id, text(session.official.name)]]);
  for (const row of [...(everyone.data?.items ?? []), ...(cases.data?.items ?? [])])
    owners.set(row.owner.id, text(row.owner.name));

  const filters: ResourceFilter[] = [
    {
      id: "owner",
      label: t("oversight.cases.filter.owner"),
      allLabel: t("oversight.cases.filter.owner.all"),
      options: [...owners].map(([id, label]) => ({ id, label })),
      value: ownerId ?? ALL,
      onChange: (value) => set({ owner: value === ALL ? ANY_OWNER : value }),
    },
    ...(offices.length > 1
      ? [
          {
            id: "scope",
            label: t("oversight.scope.label"),
            allLabel: t("oversight.scope.all"),
            options: offices.map((o) => ({ id: o.id, label: text(o.name) })),
            value: scope ?? ALL,
            onChange: (value: string) => set({ scope: value === ALL ? null : value }),
          },
        ]
      : []),
  ];

  // Another tab starts at the top of its own list.
  const showView = (next: View) => set({ view: next === "open" ? null : next, step: null });
  const viewCount: Record<View, number> = {
    open: s?.open ?? 0,
    // An appeal waiting to be accepted is counted with the appeals in progress.
    appeals: (s?.appeals ?? 0) + (s?.lateAppeals ?? 0),
    measures: s?.measuresInForce ?? 0,
    closed: s?.closedThisYear ?? 0,
  };

  const rowActions: RowAction<CaseRow>[] = [
    {
      id: "page",
      label: t("oversight.drawer.openPage"),
      isAvailable: (row) => row.canOpen,
      onAction: (row) => void navigate(`/cases/${encodeURIComponent(row.id)}`),
    },
  ];

  return (
    <PageShell variant="list">
      <PageHeader
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <ActionLink href="/cases/ladder">{t("oversight.case.ladderLink")}</ActionLink>
            {session.can.exportReports ? (
              <Button
                isPending={record.isPending}
                size="sm"
                variant="secondary"
                onPress={() =>
                  record.mutate(
                    { reportId: "cases_enforcement", format: "csv" },
                    {
                      onSuccess: () =>
                        notify.success(
                          t("oversight.cases.export.recorded", {
                            report: td(
                              "oversight.report.cases_enforcement.title",
                              "cases_enforcement",
                            ),
                          }),
                        ),
                      onError: () => notify.error(t("oversight.cases.export.failed")),
                    },
                  )
                }
              >
                {t("oversight.cases.export")}
              </Button>
            ) : null}
            {cases.data?.canIssueSteps ? (
              <Button size="sm" variant="primary" onPress={() => routeSheet.open("open-case")}>
                <Plus aria-hidden className="size-4" />
                {t("oversight.openCase.action")}
              </Button>
            ) : null}
          </div>
        }
        description={t("oversight.cases.subtitle")}
        title={t("oversight.nav.cases")}
      />

      {s ? (
        <KpiTiles label={t("oversight.cases.figures")}>
          <KpiTile
            hint={t(s.notStarted ? "oversight.cases.byStepOpened" : "oversight.cases.byStep", {
              notice: n(s.byStep.notice),
              warningCount: n(s.byStep.warning),
              fine: n(s.byStep.fine_reference),
              measure: n(s.byStep.measure),
              notStarted: n(s.notStarted),
            })}
            isSelected={view === "open"}
            label={t("oversight.cases.kpi.open")}
            value={n(s.open)}
            onPress={() => showView("open")}
          />
          <KpiTile
            hint={
              s.lateAppeals
                ? t("oversight.cases.kpi.appealsLate", { late: s.lateAppeals })
                : t("oversight.cases.kpi.appealsHint")
            }
            isSelected={view === "appeals"}
            label={t("oversight.cases.kpi.appeals")}
            value={n(s.appeals)}
            onPress={() => showView("appeals")}
          />
          <KpiTile
            hint={t("oversight.cases.kpi.measuresKinds", {
              pause: s.measureKinds.pause_new_members,
              suspension: s.measureKinds.suspension,
            })}
            isSelected={view === "measures"}
            label={t("oversight.cases.kpi.measures")}
            value={n(s.measuresInForce)}
            onPress={() => showView("measures")}
          />
          <KpiTile
            hint={t("oversight.cases.kpi.closedHint")}
            isSelected={view === "closed"}
            label={t("oversight.cases.kpi.closed")}
            value={n(s.closedThisYear)}
            onPress={() => showView("closed")}
          />
        </KpiTiles>
      ) : null}

      {s ? (
        <Tabs selectedKey={view} onSelectionChange={(key) => showView(String(key) as View)}>
          <Tabs.ListContainer className="max-w-full overflow-x-auto">
            <Tabs.List aria-label={t("oversight.cases.tabs.view")}>
              {VIEWS.map((v) => (
                <Tabs.Tab key={v} id={v}>
                  {t(`oversight.cases.tab.${v}`)}{" "}
                  <span className="ms-1 text-muted tabular-nums">{n(viewCount[v])}</span>
                  <Tabs.Indicator />
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs.ListContainer>
        </Tabs>
      ) : null}

      {s && view === "open" ? (
        <div className="max-w-full min-w-0 overflow-x-auto">
          <Segment
            aria-label={t("oversight.cases.tabs.label")}
            selectedKey={laddered ?? ALL_TAB}
            size="sm"
            onSelectionChange={(key) => set({ step: key === ALL_TAB ? null : String(key) })}
          >
            <Segment.Item id={ALL_TAB}>
              {t("oversight.cases.tab.all")}{" "}
              <span className="text-muted tabular-nums">{n(s.open)}</span>
            </Segment.Item>
            {TAB_STEPS.map((x) => (
              <Segment.Item key={x} id={x}>
                {t(`oversight.case.step.${x}`)}{" "}
                <span className="text-muted tabular-nums">{n(s.byStep[x])}</span>
              </Segment.Item>
            ))}
          </Segment>
        </div>
      ) : null}

      <ResourceTable
        ariaLabel={t("oversight.nav.cases")}
        columns={columns}
        empty={{
          title: t("oversight.cases.empty.title"),
          description: t("oversight.cases.empty.body"),
        }}
        filters={filters}
        getRowId={rowId}
        minWidth={1080}
        noMatchHint={
          cases.data && cases.data.total > 0
            ? t("oversight.cases.empty.counted", { total: n(cases.data.total) })
            : t("oversight.cases.empty.body")
        }
        paging={paging}
        resource={{
          query: cases,
          rows: cases.data?.items,
          total: cases.data?.total,
          hasMore: Boolean(cases.data?.nextCursor),
        }}
        rowActions={rowActions}
        rowTitle={rowId}
        onRowAction={(row) => drawers.open({ kind: "case", id: row.id })}
        summary={
          cases.data
            ? t("oversight.cases.listed", {
                shown: n(cases.data.items.length),
                total: n(cases.data.total),
              })
            : undefined
        }
        search={{ value: typed, onChange: setTyped, label: t("oversight.cases.search") }}
        tableId={CASES_TABLE}
        onClearAll={() => {
          setTyped("");
          set({ q: null, step: null, scope: null, owner: ANY_OWNER });
        }}
      />
      <p className="text-xs text-muted">{t("oversight.case.neverAChild")}</p>
      {opening && cases.data?.canIssueSteps ? (
        <CaseOpenSheet
          academyId={routeSheet.sheet?.academyId ?? null}
          session={session}
          onClose={routeSheet.close}
        />
      ) : null}
    </PageShell>
  );
}
