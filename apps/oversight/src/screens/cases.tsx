import type { CaseRow, CaseStep, OversightSession } from "@academorix/oversight-api";
import { useCases } from "@academorix/oversight-api/react";
import { useNavigate, useSearchParams } from "react-router";

import {
  CaseStepChip,
  DeadlineLine,
  GateChip,
  Ltr,
  OfficialLine,
  useCaseWords,
} from "@/components/case-kit";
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
import { RECORD_LISTS } from "@/lib/drawer";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useNames } from "@/lib/names";
import { useTextRef } from "@/lib/text-ref";

/*
 * Cases (design canvas, board CcCases): every suspected breach from the first notice to
 * closure, with the figures of the head. A case never names a child; records about children are
 * reached only through a named record request.
 */

const STEPS: readonly CaseStep[] = [
  "notice",
  "warning",
  "fine_reference",
  "measure",
  "appeal",
  "closed",
];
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
  const { t, text } = useI18n();
  const { n } = useFmt();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const step = STEPS.find((s) => s === params.get("step"));
  const scope = params.get("scope") ?? undefined;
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

  const cases = useCases({
    ...(step ? { step } : {}),
    ...(scope ? { scope } : {}),
    limit: paging.limit,
  });
  const s = cases.data?.summary;

  const filters: ResourceFilter[] = [
    {
      id: "step",
      label: t("oversight.cases.col.step"),
      allLabel: t("oversight.cases.allOpen"),
      options: STEPS.map((x) => ({ id: x, label: t(`oversight.case.step.${x}`) })),
      value: step ?? ALL,
      onChange: (value) => set({ step: value === ALL ? null : value }),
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
        actions={<ActionLink href="/cases/ladder">{t("oversight.case.ladderLink")}</ActionLink>}
        description={t("oversight.cases.subtitle")}
        title={t("oversight.nav.cases")}
      />

      {s ? (
        <KpiTiles label={t("oversight.cases.figures")}>
          <KpiTile
            hint={t("oversight.cases.byStep", {
              notice: n(s.byStep.notice),
              warningCount: n(s.byStep.warning),
              fine: n(s.byStep.fine_reference),
              measure: n(s.byStep.measure),
            })}
            label={t("oversight.cases.kpi.open")}
            value={n(s.open)}
          />
          <KpiTile
            hint={t("oversight.cases.kpi.appealsHint")}
            label={t("oversight.cases.kpi.appeals")}
            value={n(s.appeals)}
          />
          <KpiTile
            hint={t("oversight.cases.kpi.measuresHint")}
            label={t("oversight.cases.kpi.measures")}
            value={n(s.measuresInForce)}
          />
          <KpiTile
            hint={t("oversight.cases.kpi.closedHint")}
            label={t("oversight.cases.kpi.closed")}
            value={n(s.closedThisYear)}
          />
        </KpiTiles>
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
        summary={
          cases.data
            ? t("oversight.cases.listed", {
                shown: n(cases.data.items.length),
                total: n(cases.data.total),
              })
            : undefined
        }
        tableId={CASES_TABLE}
        onClearAll={() => set({ step: null, scope: null })}
      />
      <p className="text-xs text-muted">{t("oversight.case.neverAChild")}</p>
    </PageShell>
  );
}
