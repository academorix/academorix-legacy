import type { CaseRow, CaseStep, OversightSession } from "@academorix/oversight-api";
import { useCases } from "@academorix/oversight-api/react";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { Button } from "@heroui/react";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import {
  CaseStepChip,
  DeadlineLine,
  GateChip,
  Ltr,
  OfficialLine,
  useCaseWords,
} from "@/components/case-kit";
import { DataTable, type Column } from "@/components/data-table";
import { EntityLink } from "@/components/entity-link";
import { KpiTile, KpiTiles } from "@/components/kpi";
import { QueryState } from "@/components/kit";
import { ALL, ScopePicker } from "@/components/map-filters";
import { Picker } from "@/components/picker";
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
const PAGE = 25;

function useColumns(): Column<CaseRow>[] {
  const { t, text } = useI18n();
  const { date } = useFmt();
  const names = useNames();
  const words = useCaseWords();
  const sentence = useTextRef();
  const navigate = useNavigate();
  return [
    {
      id: "case",
      header: t("oversight.drawer.case.label"),
      render: (row) => (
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
      render: (row) => (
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
      render: (row) => (
        <span className="flex min-w-44 flex-col items-start gap-1">
          <span>{words.standard(row.standardKey)}</span>
          {row.gate ? <GateChip /> : null}
        </span>
      ),
    },
    {
      id: "step",
      header: t("oversight.cases.col.step"),
      render: (row) => (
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
      render: (row) => (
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
      render: (row) => <OfficialLine official={row.owner} />,
    },
    {
      id: "open",
      header: t("oversight.cases.col.open"),
      align: "end",
      render: (row) =>
        row.canOpen ? (
          <Button
            aria-label={t("oversight.cases.openCase", { id: row.id })}
            size="sm"
            variant="secondary"
            onPress={() => void navigate(`/cases/${encodeURIComponent(row.id)}`)}
          >
            {t("oversight.cases.open")}
          </Button>
        ) : null,
    },
  ];
}

export function CasesScreen({ session }: { session: OversightSession }) {
  const { t } = useI18n();
  const { n } = useFmt();
  const [params, setParams] = useSearchParams();
  const step = STEPS.find((s) => s === params.get("step"));
  const scope = params.get("scope") ?? undefined;
  const columns = useColumns();
  // "Show more" asks for a longer first page of the same list; a changed filter starts over.
  const [limit, setLimit] = useState(PAGE);
  const set = (changes: Record<string, string | null>) => {
    setLimit(PAGE);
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

  const cases = useCases({ ...(step ? { step } : {}), ...(scope ? { scope } : {}), limit });

  return (
    <div className="space-y-5">
      <header className="min-w-0 space-y-1">
        <h1 className="type-page-title">{t("oversight.nav.cases")}</h1>
        <p className="max-w-3xl text-sm text-muted">{t("oversight.cases.subtitle")}</p>
      </header>

      <QueryState query={cases} rows={8}>
        {(page) => {
          const s = page.summary;
          return (
            <>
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

              <div className="flex flex-wrap items-end gap-3">
                <Picker
                  className="w-56"
                  label={t("oversight.cases.col.step")}
                  options={[
                    { id: ALL, label: t("oversight.cases.allOpen") },
                    ...STEPS.map((x) => ({ id: x, label: t(`oversight.case.step.${x}`) })),
                  ]}
                  value={step ?? ALL}
                  onChange={(id) => set({ step: id === null || id === ALL ? null : id })}
                />
                <ScopePicker
                  session={session}
                  value={scope ?? ALL}
                  onChange={(x) => set({ scope: x === ALL ? null : x })}
                />
              </div>

              {page.items.length ? (
                <section className="space-y-3">
                  <DataTable
                    caption={t("oversight.nav.cases")}
                    columns={columns}
                    getRowId={(row) => row.id}
                    minWidth={1080}
                    rows={page.items}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm text-muted">
                      {t("oversight.cases.listed", {
                        shown: n(page.items.length),
                        total: n(page.total),
                      })}
                    </p>
                    {page.nextCursor && limit < 100 ? (
                      <Button
                        isPending={cases.isFetching}
                        size="sm"
                        variant="secondary"
                        onPress={() => setLimit((l) => Math.min(100, l + PAGE))}
                      >
                        {t("oversight.register.showMore")}
                      </Button>
                    ) : null}
                  </div>
                </section>
              ) : (
                <EmptyState>
                  <EmptyState.Header>
                    <EmptyState.Title>{t("oversight.cases.empty.title")}</EmptyState.Title>
                    <EmptyState.Description>
                      {page.total > 0
                        ? t("oversight.cases.empty.counted", { total: n(page.total) })
                        : t("oversight.cases.empty.body")}
                    </EmptyState.Description>
                  </EmptyState.Header>
                </EmptyState>
              )}
              <p className="text-xs text-muted">{t("oversight.case.neverAChild")}</p>
            </>
          );
        }}
      </QueryState>
    </div>
  );
}
