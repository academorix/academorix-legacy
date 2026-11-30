import {
  GENERIC_SPORT,
  SPORT_KEYS,
  type AgeBand,
  type Count,
  type OversightSession,
  type ParticipationFilterKey,
  type ParticipationFilters,
  type ParticipationPeriod,
  type ParticipationView,
  type ReportExport,
  type RetentionRow,
  type SportKey,
} from "@academorix/oversight-api";
import { useParticipation } from "@academorix/oversight-api/react";
import { AreaChart } from "@heroui-pro/react/area-chart";
import { Segment } from "@heroui-pro/react/segment";
import { Button } from "@heroui/react";
import { useSearchParams } from "react-router";

import { OfficialLine } from "@/components/case-kit/case-kit";
import { ExportStatusSheet, useExportRun } from "@/components/export-run/export-run";
import { ChartFigure } from "@/components/chart-figure/chart-figure";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { useCursorList } from "@/components/kit-console/use-cursor-list";
import { ALL, Filters, type ResourceFilter } from "@/components/kit-console/filters";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import { KpiTile, KpiTiles } from "@/components/kpi/kpi";
import {
  AsOfLine,
  CountValue,
  DataBar,
  Panel,
  QueryState,
  RateValue,
  usePrivacyText,
} from "@/components/kit/kit";
import { useOffices } from "@/components/map-filters/map-filters";
import { Notice } from "@/components/notice/notice";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";
import { PathwayPanel } from "@/screens/pathway";

/*
 * Participation (design canvas, board CcParticipation; its second view is board CcPathway):
 * athletes by sport, age band, gender and region, with the floor and the second hidden cell
 * decided by the server. The filters live in the address. A filter that would show a small group
 * is refused whole, with the filters that would fit. Nothing here names a child.
 */

const PERIODS: readonly ParticipationPeriod[] = ["30d", "term", "year"];
const SPORTS: readonly SportKey[] = SPORT_KEYS;
const AGES: readonly AgeBand[] = ["u8", "8_11", "12_15", "16_17"];
const THROUGH = ["academorix", "portal", "import"] as const;
const REPORTS = [
  "participation_sport_age",
  "retention_12_months",
  "pathway_counts",
  "girls_in_sport",
];

const num = (c: Count) => (c.kind === "value" ? c.n : null);

function useFilterWords() {
  const { t } = useI18n();
  const names = useNames();
  return (f: ParticipationFilters): string[] => [
    ...(f.sport ? [t(`oversight.sport.${f.sport}`)] : []),
    ...(f.scope ? [names.scope(f.scope)] : []),
    ...(f.reportsThrough ? [t(`oversight.through.${f.reportsThrough}`)] : []),
    ...(f.gender ? [t(`oversight.participation.filter.gender.${f.gender}`)] : []),
    ...(f.age ? [t(`oversight.age.${f.age}`)] : []),
  ];
}

function Refusal({
  view,
  onWiden,
}: {
  view: ParticipationView;
  onWiden: (filter: ParticipationFilterKey, value: string | null) => void;
}) {
  const { t } = useI18n();
  const { list } = useFmt();
  const names = useNames();
  const words = useFilterWords();
  const refusal = view.refused;
  if (!refusal) return null;
  const showing = words(view.applied);
  return (
    <Notice kind="warning" role="alert" title={t("oversight.participation.refused.title")}>
      <span className="block">
        {t("oversight.participation.refused.body", { group: list(words(refusal.asked)) })}
      </span>
      <span className="mt-1 block text-xs">
        {t("oversight.participation.refused.showing", {
          showing: showing.length ? list(showing) : t("oversight.participation.refused.everything"),
        })}
      </span>
      {refusal.widen.length ? (
        <span className="mt-2 flex flex-wrap gap-2">
          {refusal.widen.map((w) => (
            <Button
              key={w.filter}
              size="sm"
              variant="secondary"
              onPress={() => onWiden(w.filter, w.value)}
            >
              {w.filter === "scope" && w.value
                ? t("oversight.participation.widen.scope", { place: names.scope(w.value) })
                : t(
                    w.filter === "scope"
                      ? "oversight.participation.widen.scopeClear"
                      : `oversight.participation.widen.${w.filter}`,
                  )}
            </Button>
          ))}
        </span>
      ) : null}
    </Notice>
  );
}

function Kpis({ view }: { view: ParticipationView }) {
  const { t, format } = useI18n();
  const text = usePrivacyText();
  const k = view.kpis;
  const since = format.date(k.retention12.cohort, { month: "short", year: "numeric" });
  return (
    <KpiTiles label={t("oversight.participation.title")}>
      <KpiTile
        hint={
          k.activeChange
            ? t("oversight.participation.kpi.activeChange", {
                pct: format.percent(k.activeChange.pct / 100, { maximumFractionDigits: 1 }),
                since,
              })
            : undefined
        }
        label={t("oversight.participation.kpi.active")}
        value={text.count(k.active)}
      />
      {k.girls ? (
        <KpiTile
          hint={t("oversight.participation.kpi.girlsHint", {
            girls: text.count(k.girls.count),
            boys: text.count(k.girls.boys),
          })}
          label={t("oversight.participation.kpi.girls")}
          value={text.rate(k.girls.share)}
        />
      ) : null}
      <KpiTile
        hint={t(`oversight.participation.kpi.new.${view.period.key}`)}
        label={t("oversight.participation.kpi.new")}
        value={text.count(k.newRegistrations)}
      />
      <KpiTile
        hint={t("oversight.participation.kpi.retentionHint", { month: since })}
        label={t("oversight.participation.kpi.retention")}
        value={text.rate(k.retention12.rate)}
      />
      <KpiTile
        hint={t("oversight.participation.kpi.attendanceHint")}
        label={t("oversight.participation.kpi.attendance")}
        value={text.rate(k.attendance)}
      />
    </KpiTiles>
  );
}

interface TableRow {
  id: string;
  label: string;
  cells: readonly Count[];
  total: Count;
}

/*
 * The table cells that draw more than a word are components of their own, defined once here (a component defined
 * inside a screen is a new component on every render).
 */

// Which age band a cell shows is the column's, so the cell is made for it once per column.
const sportAgeCellOf = (index: number) => (r: TableRow) => <CountValue value={r.cells[index]!} />;
const sportAgeTotalOf = (r: TableRow) => <CountValue value={r.total} />;

function SportAgeTable({ view }: { view: ParticipationView }) {
  const { t } = useI18n();
  const { n } = useFmt();
  const names = useNames();
  const table = view.bySportAge;
  const rows: TableRow[] = [
    ...table.rows.map((r) => ({
      id: r.sport ?? GENERIC_SPORT,
      label: t(`oversight.sport.${r.sport ?? GENERIC_SPORT}`),
      cells: r.cells,
      total: r.total,
    })),
    {
      id: "all",
      label: t("oversight.participation.table.all"),
      cells: table.totals,
      total: table.total,
    },
  ];
  const columns: SummaryColumn<TableRow>[] = [
    { id: "sport", header: t("oversight.participation.table.sport"), cell: (r) => r.label },
    ...table.bands.map((b, i) => ({
      id: b,
      header: t(`oversight.age.${b}`),
      align: "end" as const,
      cell: sportAgeCellOf(i),
    })),
    {
      id: "total",
      header: t("oversight.participation.table.total"),
      align: "end",
      cell: sportAgeTotalOf,
    },
  ];
  const place = view.applied.scope
    ? names.scope(view.applied.scope)
    : t("oversight.participation.table.everywhere");
  return (
    <Panel
      aside={
        <span className="text-xs text-muted">
          {t("oversight.participation.table.place", {
            place,
            academies: n(view.place.academies),
            athletes: num(view.place.athletes) === null ? "" : n(num(view.place.athletes)!),
          })}
        </span>
      }
      title={t("oversight.participation.table.title")}
    >
      <SummaryTable
        caption={t("oversight.participation.table.title")}
        columns={columns}
        getRowId={(r) => r.id}
        minWidth={560}
        rows={rows}
      />
      <p className="mt-3 text-xs text-muted">
        {t("oversight.participation.table.note", {
          underFloor: table.suppression.underFloor,
          secondary: table.suppression.secondary,
        })}
      </p>
    </Panel>
  );
}

function GirlsShare({ view }: { view: ParticipationView }) {
  const { t } = useI18n();
  const { pct } = useFmt();
  const names = useNames();
  const text = usePrivacyText();
  const national = view.girlsShare.national;
  const line = national.kind === "value" ? national.pct : null;
  const place = view.applied.scope
    ? names.scope(view.applied.scope)
    : t("oversight.participation.table.everywhere");
  return (
    <Panel title={t("oversight.participation.girls.title")}>
      <p className="mb-3 text-xs text-muted">
        {t("oversight.participation.girls.sub", {
          place,
          pct: line === null ? text.rate(national) : pct(line),
        })}
      </p>
      <ul className="space-y-2.5">
        {view.girlsShare.bySport.map((row) => (
          <li
            key={row.sport}
            className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_3rem] items-center gap-3 text-sm"
          >
            <span className="wrap-break-word">{t(`oversight.sport.${row.sport}`)}</span>
            <span className="relative block">
              <DataBar
                label={`${t(`oversight.sport.${row.sport}`)}: ${text.rate(row.share)}`}
                share={row.share.kind === "value" ? row.share.pct : 0}
              />
              {line !== null ? (
                <span
                  aria-hidden
                  className="absolute -top-0.5 h-3.5 w-0.5 rounded-mark bg-foreground"
                  style={{ insetInlineStart: `${line}%` }}
                />
              ) : null}
            </span>
            <span className="text-end tabular-nums">
              <RateValue value={row.share} />
            </span>
          </li>
        ))}
      </ul>
      {line !== null ? (
        <p className="mt-3 text-xs text-muted">
          {t("oversight.participation.girls.line", { pct: pct(line) })}
        </p>
      ) : null}
    </Panel>
  );
}

function Trend({ view }: { view: ParticipationView }) {
  const { t } = useI18n();
  const { month, monthYear } = useFmt();
  const names = useNames();
  const text = usePrivacyText();
  const place = view.applied.scope
    ? names.scope(view.applied.scope)
    : t("oversight.participation.table.everywhere");
  const hasGirls = view.trend.some((p) => p.girls !== null);
  const first = view.trend[0];
  const last = view.trend[view.trend.length - 1];
  // Suppressed or banded points print as the server cut them ("Fewer than 6"), never as a number.
  const girlsAt = (p: (typeof view.trend)[number]) => (p.girls ? text.count(p.girls) : "\u2013");
  return (
    <Panel title={t("oversight.participation.trend.title")}>
      <p className="mb-3 text-xs text-muted">{t("oversight.participation.trend.sub", { place })}</p>
      <ChartFigure
        legend={[
          { label: t("oversight.participation.trend.all"), line: "solid" },
          ...(hasGirls
            ? [{ label: t("oversight.participation.trend.girls"), line: "dashed" as const }]
            : []),
        ]}
        summary={
          first && last
            ? `${t("oversight.participation.trend.summary", {
                place,
                from: monthYear(first.month),
                to: monthYear(last.month),
                first: text.count(first.all),
                last: text.count(last.all),
              })}${
                hasGirls && last.girls
                  ? ` ${t("oversight.participation.trend.summaryGirls", {
                      girls: text.count(last.girls),
                    })}`
                  : ""
              }`
            : t("oversight.participation.trend.title")
        }
        table={{
          head: [
            t("oversight.chart.month"),
            t("oversight.participation.trend.all"),
            ...(hasGirls ? [t("oversight.participation.trend.girls")] : []),
          ],
          rows: view.trend.map((p) => [
            monthYear(p.month),
            text.count(p.all),
            ...(hasGirls ? [girlsAt(p)] : []),
          ]),
        }}
        title={t("oversight.participation.trend.title")}
      >
        <div dir="ltr">
          <AreaChart
            data={view.trend.map((p) => ({
              month: month(p.month),
              all: num(p.all),
              girls: p.girls ? num(p.girls) : null,
            }))}
            height={220}
          >
            <AreaChart.Grid vertical={false} />
            <AreaChart.XAxis dataKey="month" minTickGap={24} tickMargin={8} />
            <AreaChart.YAxis width={48} />
            <AreaChart.Area
              dataKey="all"
              dot={false}
              fill="transparent"
              isAnimationActive={false}
              name={t("oversight.participation.trend.all")}
              stroke="var(--mark)"
              strokeWidth={2}
              type="monotone"
            />
            {hasGirls ? (
              <AreaChart.Area
                dataKey="girls"
                dot={false}
                fill="transparent"
                isAnimationActive={false}
                name={t("oversight.participation.trend.girls")}
                stroke="var(--foreground)"
                strokeDasharray="4 3"
                strokeWidth={2}
                type="monotone"
              />
            ) : null}
            <AreaChart.Tooltip content={<AreaChart.TooltipContent />} />
          </AreaChart>
        </div>
      </ChartFigure>
    </Panel>
  );
}

type RetentionTableRow = Pick<RetentionRow, "joined" | "after6" | "after12"> & {
  id: string;
  label: string;
};

const retentionJoinedOf = (x: RetentionTableRow) => <CountValue value={x.joined} />;
const retentionAfter6Of = (x: RetentionTableRow) => <RateValue value={x.after6} />;
const retentionAfter12Of = (x: RetentionTableRow) => <RateValue value={x.after12} />;

function Retention({ view }: { view: ParticipationView }) {
  const { t, format } = useI18n();
  const names = useNames();
  const r = view.retention;
  const rows: RetentionTableRow[] = [
    ...r.rows.map((x) => ({ ...x, id: x.areaId, label: names.area(x.areaId) })),
    { ...r.all, id: "all", label: t("oversight.participation.retention.all") },
  ];
  const columns: SummaryColumn<RetentionTableRow>[] = [
    { id: "region", header: t("oversight.participation.retention.region"), cell: (x) => x.label },
    {
      id: "joined",
      header: t("oversight.participation.retention.joined"),
      align: "end",
      cell: retentionJoinedOf,
    },
    {
      id: "after6",
      header: t("oversight.participation.retention.after6"),
      align: "end",
      cell: retentionAfter6Of,
    },
    {
      id: "after12",
      header: t("oversight.participation.retention.after12"),
      align: "end",
      cell: retentionAfter12Of,
    },
  ];
  return (
    <Panel title={t("oversight.participation.retention.title")}>
      <p className="mb-3 text-xs text-muted">
        {t("oversight.participation.retention.sub", {
          month: format.date(r.cohort, { month: "long", year: "numeric" }),
        })}
      </p>
      <SummaryTable
        caption={t("oversight.participation.retention.title")}
        columns={columns}
        getRowId={(x) => x.id}
        minWidth={480}
        rows={rows}
      />
    </Panel>
  );
}

const exporterOf = (r: ReportExport) => <OfficialLine official={r.by} />;

function Exports({ session }: { session: OversightSession }) {
  const { t, td, text } = useI18n();
  const { date, time, n } = useFmt();
  // Only the exports of this page's own reports: the server's filter, a page at a time.
  const { state: exports, paging } = useCursorList(
    "reports",
    "listReportExports",
    { reportIds: REPORTS },
    { tableId: "participation-exports", getId: (r) => r.id },
  );
  type Row = NonNullable<typeof exports.data>[number];
  const columns: SummaryColumn<Row>[] = [
    {
      id: "report",
      header: t("oversight.reports.exports.col.report"),
      cell: (r) => td(`oversight.report.${r.titleKey}.title`, r.titleKey),
    },
    {
      id: "when",
      header: t("oversight.reports.exports.col.when"),
      cell: (r) => t("oversight.reports.when", { date: date(r.at), time: time(r.at) }),
    },
    { id: "who", header: t("oversight.reports.exports.col.who"), cell: exporterOf },
    {
      id: "format",
      header: t("oversight.reports.exports.col.format"),
      cell: (r) => r.format.toUpperCase(),
    },
    {
      id: "suppression",
      header: t("oversight.reports.exports.col.suppression"),
      cell: (r) =>
        r.suppression === null
          ? t("oversight.reports.exports.noChildren")
          : r.suppression.underFloor + r.suppression.hidden === 0
            ? t("oversight.reports.exports.noSmall")
            : t("oversight.reports.exports.suppressed", {
                underFloor: r.suppression.underFloor,
                hidden: n(r.suppression.hidden),
              }),
    },
  ];
  return (
    <QueryState query={exports} rows={4}>
      {(mine) => {
        return (
          <Panel title={t("oversight.participation.exports.title")}>
            <p className="mb-3 text-xs text-muted">
              {t("oversight.participation.exports.sub", {
                authority: text(session.authority.name),
              })}
            </p>
            {mine.length ? (
              <SummaryTable
                caption={t("oversight.participation.exports.title")}
                columns={columns}
                getRowId={(r) => r.id}
                minWidth={720}
                paging={paging}
                rows={mine}
              />
            ) : (
              <p className="text-sm text-muted">{t("oversight.reports.exports.empty")}</p>
            )}
            <p className="mt-3 text-xs text-muted">{t("oversight.participation.exports.foot")}</p>
          </Panel>
        );
      }}
    </QueryState>
  );
}

export function ParticipationScreen({ session }: { session: OversightSession }) {
  const { t, td, text } = useI18n();
  const { date } = useFmt();
  const offices = useOffices(session);
  const [params, setParams] = useSearchParams();
  const exportRun = useExportRun(
    "participation_sport_age",
    td("oversight.report.participation_sport_age.title", "participation_sport_age"),
  );
  const pathway = params.get("view") === "pathway";
  const period = PERIODS.find((p) => p === params.get("period")) ?? "30d";
  const sport = SPORTS.find((s) => s === params.get("sport"));
  const gender =
    params.get("gender") === "girls" || params.get("gender") === "boys"
      ? (params.get("gender") as "girls" | "boys")
      : undefined;
  const age = AGES.find((a) => a === params.get("age"));
  const through = THROUGH.find((x) => x === params.get("through"));
  const scopeParam = params.get("scope") ?? undefined;
  const scopes = [
    ...offices.map((o) => ({ id: o.id, label: text(o.name) })),
    ...(session.reach.all
      ? session.profile.areas.map((a) => ({ id: a.id, label: text(a.name) }))
      : []),
  ];
  const scope = scopes.find((s) => s.id === scopeParam)?.id;
  const query = {
    period,
    ...(sport ? { sport } : {}),
    ...(scope ? { scope } : {}),
    ...(gender ? { gender } : {}),
    ...(age ? { age } : {}),
    ...(through ? { reportsThrough: through } : {}),
  };
  const participation = useParticipation(query);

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
  const filter = (
    id: string,
    label: string,
    allLabel: string,
    options: { id: string; label: string }[],
    value: string | undefined,
    param: string,
  ): ResourceFilter => ({
    id,
    label,
    allLabel,
    options,
    value: value ?? ALL,
    onChange: (v) => set({ [param]: v === ALL ? null : v }),
  });
  const filters: ResourceFilter[] = [
    filter(
      "sport",
      t("oversight.participation.filter.sport"),
      t("oversight.participation.filter.sport.all"),
      SPORTS.map((s) => ({ id: s, label: t(`oversight.sport.${s}`) })),
      sport,
      "sport",
    ),
    filter(
      "scope",
      t("oversight.participation.filter.scope"),
      t("oversight.participation.filter.scope.all"),
      scopes,
      scope,
      "scope",
    ),
    filter(
      "gender",
      t("oversight.participation.filter.gender"),
      t("oversight.participation.filter.gender.all"),
      (["girls", "boys"] as const).map((g) => ({
        id: g,
        label: t(`oversight.participation.filter.gender.${g}`),
      })),
      gender,
      "gender",
    ),
    filter(
      "age",
      t("oversight.participation.filter.age"),
      t("oversight.participation.filter.age.all"),
      AGES.map((a) => ({ id: a, label: t(`oversight.age.${a}`) })),
      age,
      "age",
    ),
    filter(
      "through",
      t("oversight.participation.filter.through"),
      t("oversight.participation.filter.through.all"),
      THROUGH.map((x) => ({ id: x, label: t(`oversight.through.${x}`) })),
      through,
      "through",
    ),
  ];
  const widen = (key: ParticipationFilterKey, value: string | null) =>
    set({ [key === "reportsThrough" ? "through" : key]: key === "scope" ? value : null });
  const d = participation.data;

  return (
    <PageShell variant="list">
      <PageHeader
        actions={
          <Segment
            aria-label={t("oversight.participation.view.label")}
            selectedKey={pathway ? "pathway" : "participation"}
            size="sm"
            onSelectionChange={(key) =>
              setParams(key === "pathway" ? { view: "pathway" } : {}, { replace: true })
            }
          >
            <Segment.Item id="participation">
              {t("oversight.participation.view.participation")}
            </Segment.Item>
            <Segment.Item id="pathway">{t("oversight.participation.view.pathway")}</Segment.Item>
          </Segment>
        }
        description={
          d && !pathway ? (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
              <span>
                {t("oversight.participation.head", {
                  academies: d.place.academies,
                  from: date(d.period.from),
                  to: date(d.period.to),
                })}
              </span>
              <AsOfLine at={d.asOf.at} />
            </span>
          ) : undefined
        }
        title={t("oversight.nav.participation")}
      />

      {pathway ? (
        <PathwayPanel session={session} />
      ) : (
        <QueryState query={participation} rows={10}>
          {(view) => (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <Segment
                  aria-label={t("oversight.participation.period.label")}
                  selectedKey={period}
                  size="sm"
                  onSelectionChange={(key) => set({ period: key === "30d" ? null : String(key) })}
                >
                  {PERIODS.map((p) => (
                    <Segment.Item key={p} id={p}>
                      {t(`oversight.period.${p}`)}
                    </Segment.Item>
                  ))}
                </Segment>
                <Filters
                  filters={filters}
                  onClearAll={() =>
                    set({ sport: null, scope: null, gender: null, age: null, through: null })
                  }
                />
                {view.can.export ? (
                  <span className="ms-auto flex flex-wrap items-center gap-3">
                    {sport || age || gender || through ? (
                      <span className="text-xs text-muted">
                        {t("oversight.participation.exportScope")}
                      </span>
                    ) : null}
                    <Button
                      isPending={exportRun.isPending}
                      size="sm"
                      variant="secondary"
                      onPress={() =>
                        exportRun.start("csv", { filters: scope ? { scope } : undefined })
                      }
                    >
                      {t("oversight.participation.export")}
                    </Button>
                  </span>
                ) : null}
              </div>
              <p className="text-xs text-muted">{t("oversight.participation.once")}</p>
              <Refusal view={view} onWiden={widen} />
              <Kpis view={view} />
              <SportAgeTable view={view} />
              <div className="grid gap-4 xl:grid-cols-2">
                <GirlsShare view={view} />
                <Trend view={view} />
              </div>
              <Retention view={view} />
              <Exports session={session} />
              <ExportStatusSheet run={exportRun} />
            </>
          )}
        </QueryState>
      )}
    </PageShell>
  );
}
