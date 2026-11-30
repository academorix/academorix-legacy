import type {
  AcademyPage,
  CaseRow,
  InspectionRow,
  OversightSession,
} from "@academorix/oversight-api";
import { useAcademyInspections } from "@academorix/oversight-api/react";

import { CircleCheck, ListCheck } from "@gravity-ui/icons";
import { Button } from "@heroui/react";

import {
  CaseStepChip,
  DeadlineLine,
  GateChip,
  Ltr,
  OfficialLine,
  useCaseWords,
} from "@/components/case-kit/case-kit";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { EntityLink } from "@/components/entity-link/entity-link";
import { EmptyState } from "@/components/kit-console/empty-state";
import { useCursorList } from "@/components/kit-console/use-cursor-list";
import { Panel, PersonLine, QueryState, useFindingsText, VisitChip } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { ActionLink } from "@/components/pressable/pressable";
import { useRouteSheet } from "@/functions/drawer.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useTextRef } from "@/functions/text-ref.function";

/*
 * The academy page's Inspections and Cases tabs (design canvas, board CcAcademy: "Inspections 6",
 * "Cases 0"). Each lists what its tab count says, as the server answers it for this official: an
 * unannounced visit still to come is not here for an official who cannot plan it. The same lists
 * are the pages of those sections, cut to the academy. No row names a child.
 */

function useVisitColumns(): SummaryColumn<InspectionRow>[] {
  const { t, td, text } = useI18n();
  const { date } = useFmt();
  const findings = useFindingsText();
  return [
    {
      id: "date",
      header: t("oversight.academy.visits.col.date"),
      cell: (row) => (
        <span className="block space-y-0.5">
          <EntityLink className="font-semibold" entity={{ kind: "inspection", id: row.id }}>
            {date(row.date)} <span dir="ltr">{row.time}</span>
          </EntityLink>
          <span className="block text-xs font-normal text-muted">
            <Ltr>{row.number}</Ltr>
          </span>
        </span>
      ),
    },
    {
      id: "kind",
      header: t("oversight.academy.visits.col.kind"),
      cell: (row) => td(`oversight.visit.kind.${row.kind}`, row.kind),
    },
    {
      id: "branch",
      header: t("oversight.academy.visits.col.branch"),
      cell: (row) => text(row.branch.name),
    },
    {
      id: "inspector",
      header: t("oversight.academy.visits.col.inspector"),
      cell: (row) => <PersonLine person={row.inspector} />,
    },
    {
      id: "status",
      header: t("oversight.academy.visits.col.status"),
      cell: (row) => (
        <span className="flex flex-col items-start gap-1">
          <VisitChip status={row.status} />
          {row.problem ? (
            <StatusChip
              icon={CircleCheck}
              label={t(`oversight.academy.visits.problem.${row.problem}`)}
              tone="warning"
            />
          ) : null}
          {!row.noticeToAcademy && row.status !== "done" ? (
            <span className="text-xs text-muted">{t("oversight.academy.visits.noNotice")}</span>
          ) : null}
        </span>
      ),
    },
    {
      id: "findings",
      header: t("oversight.academy.visits.col.findings"),
      cell: (row) => (row.status === "done" ? findings(row.findings) : null),
    },
  ];
}

export function InspectionsTab({
  page,
  session,
}: {
  page: AcademyPage;
  session: OversightSession;
}) {
  const { t } = useI18n();
  const visits = useAcademyInspections(page.academy.id);
  const columns = useVisitColumns();
  return (
    <QueryState query={visits} rows={5}>
      {(data) => (
        <Panel
          aside={
            session.can.sections.includes("inspections") ? (
              <ActionLink href="/inspections">{t("oversight.academy.visits.all")}</ActionLink>
            ) : null
          }
          title={t("oversight.academy.visits.title")}
        >
          {data.items.length ? (
            <SummaryTable
              caption={t("oversight.academy.visits.title")}
              columns={columns}
              getRowId={(row) => row.id}
              minWidth={820}
              rows={data.items}
            />
          ) : (
            <EmptyState
              icon={<ListCheck aria-hidden className="size-5" />}
              title={t("oversight.academy.visits.empty")}
              why={
                page.licence.status === "applicant"
                  ? t("oversight.academy.visits.emptyWhy")
                  : undefined
              }
            />
          )}
        </Panel>
      )}
    </QueryState>
  );
}

function useCaseColumns(): SummaryColumn<CaseRow>[] {
  const { t } = useI18n();
  const { date } = useFmt();
  const words = useCaseWords();
  const sentence = useTextRef();
  return [
    {
      id: "case",
      header: t("oversight.drawer.case.label"),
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
      id: "standard",
      header: t("oversight.cases.col.standard"),
      cell: (row) => (
        <span className="flex min-w-40 flex-col items-start gap-1">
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

export function CasesTab({ page }: { page: AcademyPage }) {
  const { t } = useI18n();
  const routeSheet = useRouteSheet();
  const { state: cases, paging } = useCursorList(
    "cases",
    "listCases",
    { academyId: page.academy.id },
    { tableId: "academy-cases", getId: (row) => row.id },
  );
  const columns = useCaseColumns();
  return (
    <QueryState query={cases} rows={5}>
      {(rows) => (
        <Panel
          aside={<ActionLink href="/cases">{t("oversight.academy.cases.all")}</ActionLink>}
          title={t("oversight.academy.cases.title")}
        >
          {rows.length ? (
            <SummaryTable
              caption={t("oversight.academy.cases.title")}
              columns={columns}
              getRowId={(row) => row.id}
              minWidth={900}
              paging={paging}
              rows={rows}
            />
          ) : (
            <EmptyState
              action={
                page.can.openCase ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() => routeSheet.open("open-case", page.academy.id)}
                  >
                    {t("oversight.openCase.action")}
                  </Button>
                ) : undefined
              }
              title={t("oversight.academy.cases.empty")}
              why={t("oversight.academy.cases.emptyWhy")}
            />
          )}
        </Panel>
      )}
    </QueryState>
  );
}
