import type {
  InspectorTimeRow,
  OversightSession,
  VisitTimeOutlier,
  VisitTimeRow,
} from "@academorix/oversight-api";
import { useInspectorTimes } from "@academorix/oversight-api/react";
import { Clock, TriangleExclamation } from "@gravity-ui/icons";
import { useSearchParams } from "react-router";

import { OfficialLine } from "@/components/case-kit";
import { useChecklistWords } from "@/components/checklist/use-words";
import { EntityLink } from "@/components/entity-link";
import { InspectionsTabs } from "@/components/inspections-tabs";
import { QueryState, ToneChip } from "@/components/kit";
import { ALL, type ResourceFilter } from "@/components/kit-console/filters";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import { ResourceTable, type ResourceColumn } from "@/components/kit-console/resource-table";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { useCursorList } from "@/components/kit-console/use-cursor-list";
import { useDuration } from "@/components/visit-mode/visit-timeline";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import {
  OUTLIER_FILTERS,
  percentOfUsual,
  timesQuery,
  timesViewOf,
  usualSeconds,
} from "@/lib/visit-times";
import { NotAvailableScreen } from "@/screens/not-available";

/*
 * Time on site (wave 5, officials who review visits): how long each visit was on site against the usual time of its
 * checklist pack, by inspector and visit by visit, with the ones far outside the usual flagged. The time is the time
 * the app was open on the visit, a pause not counted; nothing here says where anyone was, and how long the detail is
 * kept is said on the page (`retentionMonths`). The server owns the order and the page (a cursor page at a time).
 */

const TABLE = "visit-times";
const rowId = (r: VisitTimeRow) => r.inspectionId;

export function VisitTimesScreen({ session }: { session: OversightSession }) {
  return session.can.reviewVisits ? (
    <Review session={session} />
  ) : (
    <NotAvailableScreen kind="forbidden" />
  );
}

function OutlierChip({ outlier }: { outlier: VisitTimeOutlier }) {
  const { t } = useI18n();
  return (
    <ToneChip
      icon={TriangleExclamation}
      label={t(`oversight.visitTimes.outlier.${outlier}`)}
      tone="warning"
    />
  );
}

function Review({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const { n, date } = useFmt();
  const duration = useDuration();
  const words = useChecklistWords();
  const [params, setParams] = useSearchParams();
  const view = timesViewOf({ outlier: params.get("outlier") });
  const byInspector = useInspectorTimes({}, true);
  const { resource, paging, first } = useCursorList(
    "inspections",
    "listVisitTimes",
    timesQuery(view),
    { tableId: TABLE, getId: rowId },
  );

  const percent = (ratio: number | null) => {
    const p = percentOfUsual(ratio);
    return p === null
      ? t("oversight.visitTimes.ratio.none")
      : t("oversight.visitTimes.ratio.of", { percent: n(p) });
  };

  const inspectorColumns: SummaryColumn<InspectorTimeRow>[] = [
    {
      id: "inspector",
      header: t("oversight.visitTimes.col.inspector"),
      cell: (r) => <OfficialLine official={r.inspector} />,
    },
    {
      id: "visits",
      header: t("oversight.visitTimes.col.visits"),
      align: "end",
      cell: (r) => n(r.visits),
    },
    {
      id: "onSite",
      header: t("oversight.visitTimes.col.onSite"),
      align: "end",
      cell: (r) => duration(r.onSiteSeconds),
    },
    {
      id: "usual",
      header: t("oversight.visitTimes.col.usual"),
      align: "end",
      cell: (r) => duration(r.packSeconds),
    },
    {
      id: "ratio",
      header: t("oversight.visitTimes.col.ratio"),
      align: "end",
      cell: (r) => percent(r.ratio),
    },
    {
      id: "outliers",
      header: t("oversight.visitTimes.col.outliers"),
      align: "end",
      cell: (r) =>
        t("oversight.visitTimes.outliers.line", {
          short: n(r.outliers.short),
          long: n(r.outliers.long),
        }),
    },
  ];

  const filters: ResourceFilter[] = [
    {
      id: "outlier",
      label: t("oversight.visitTimes.filter.label"),
      allLabel: t("oversight.visitTimes.filter.all"),
      options: OUTLIER_FILTERS.map((id) => ({
        id,
        label: t(`oversight.visitTimes.outlier.${id}`),
      })),
      value: view.outlier ?? ALL,
      onChange: (value) =>
        setParams(
          (prev) => {
            const out = new URLSearchParams(prev);
            const next = OUTLIER_FILTERS.find((o) => o === value);
            if (next) out.set("outlier", next);
            else out.delete("outlier");
            return out;
          },
          { replace: true },
        ),
    },
  ];

  const columns: ResourceColumn<VisitTimeRow>[] = [
    {
      id: "academy",
      header: t("oversight.visitTimes.col.academy"),
      isPrimary: true,
      cell: (r) => (
        <span className="block space-y-1">
          <EntityLink entity={{ kind: "academy", id: r.academy.id }}>
            {text(r.academy.name)}
          </EntityLink>
          <span className="block text-xs font-normal text-muted">{words.kind(r.visitKind)}</span>
        </span>
      ),
    },
    {
      id: "inspector",
      header: t("oversight.visitTimes.col.inspector"),
      cell: (r) => <OfficialLine official={r.inspector} />,
    },
    {
      id: "date",
      header: t("oversight.visitTimes.col.date"),
      cell: (r) => <span className="whitespace-nowrap">{date(r.date)}</span>,
    },
    {
      id: "onSite",
      header: t("oversight.visitTimes.col.onSite"),
      cell: (r) => (
        <span className="block space-y-0.5">
          <span className="block font-medium">{duration(r.onSiteSeconds)}</span>
          {r.state === "on_site" ? (
            <ToneChip icon={Clock} label={t("oversight.visitTimes.state.on_site")} tone="success" />
          ) : null}
        </span>
      ),
    },
    {
      id: "usual",
      header: t("oversight.visitTimes.col.usual"),
      cell: (r) => duration(usualSeconds(r.packMinutes)),
    },
    {
      id: "ratio",
      header: t("oversight.visitTimes.col.ratio"),
      cell: (r) => (
        <span className="block space-y-1">
          <span className="block">{percent(r.ratio)}</span>
          {r.outlier ? <OutlierChip outlier={r.outlier} /> : null}
        </span>
      ),
    },
    {
      id: "away",
      header: t("oversight.visitTimes.col.away"),
      cell: (r) => (
        <span className="block text-sm">
          {t("oversight.visitTimes.away", {
            paused: duration(r.pausedSeconds),
            away: duration(r.outOfAppSeconds),
          })}
        </span>
      ),
    },
  ];

  return (
    <PageShell variant="list">
      <PageHeader
        description={t("oversight.visitTimes.subtitle", {
          authority: session.authority.shortName,
        })}
        title={t("oversight.visitTimes.title")}
      />
      <InspectionsTabs current="time" session={session} />

      <section aria-labelledby="times-by-inspector" className="space-y-3">
        <h2 className="type-section-title" id="times-by-inspector">
          {t("oversight.visitTimes.byInspector.title")}
        </h2>
        <QueryState query={byInspector} rows={4}>
          {(data) => (
            <div className="space-y-2">
              <SummaryTable
                caption={t("oversight.visitTimes.byInspector.title")}
                columns={inspectorColumns}
                getRowId={(r) => r.inspector.id}
                minWidth={760}
                rows={data.inspectors}
                totals={[
                  {
                    id: "all",
                    label: t("oversight.visitTimes.total.label"),
                    value: t("oversight.visitTimes.total.value", {
                      visits: n(data.visits),
                      outliers: n(data.outliers),
                    }),
                  },
                ]}
              />
              <p className="text-xs text-muted">
                {t("oversight.visitTimes.retention", { months: n(data.retentionMonths) })}
              </p>
            </div>
          )}
        </QueryState>
      </section>

      <section aria-labelledby="times-visits" className="space-y-3">
        <h2 className="type-section-title" id="times-visits">
          {t("oversight.visitTimes.visits.title")}
        </h2>
        <ResourceTable
          ariaLabel={t("oversight.visitTimes.visits.title")}
          columns={columns}
          empty={{
            title: t("oversight.visitTimes.empty.title"),
            description: t("oversight.visitTimes.empty.body"),
          }}
          filters={filters}
          getRowId={rowId}
          minWidth={980}
          paging={paging}
          resource={resource}
          rowTitle={(r) => `${text(r.academy.name)} · ${date(r.date)}`}
          summary={
            first
              ? t("oversight.visitTimes.listed", { shown: n(paging.loaded), total: n(first.total) })
              : undefined
          }
          tableId={TABLE}
          onClearAll={() =>
            setParams(
              (prev) => {
                const out = new URLSearchParams(prev);
                out.delete("outlier");
                return out;
              },
              { replace: true },
            )
          }
        />
      </section>
    </PageShell>
  );
}
