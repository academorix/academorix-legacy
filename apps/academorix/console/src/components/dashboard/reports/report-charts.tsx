import type { ReportData } from "@academorix/api";
import type { ReportColumn, ReportTable } from "@academorix/domain";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { InlineDisclosure } from "@/components/platform/disclosure-section";
import { useT } from "@/components/i18n/i18n";

import { BarsChart, BilledCollectedChart, ChartCard, SERIES, useMetricFormat } from "../analytics";
import { funnelChartRows, funnelEnds, hasFunnelFigures } from "../analytics/overview-model";
import { formatMonth } from "../format";
import { Panel } from "../ui";
import { ReportDataTable } from "./kit";
import {
  barsHeight,
  bucketInvoices,
  bucketRows,
  churnRows,
  hasRates,
  rateRows,
  revenueRows,
  topBy,
} from "./report-chart-model";
import { bucketKey } from "./report-columns-model";
import { CohortGrid } from "./report-cohorts";

/*
 * One chart per report, chosen by the data's job (dataviz): magnitude over time → billed bars and
 * a collected line; composition by bucket → bars in bucket order; share per entity → one-series
 * horizontal bars; a funnel → horizontal bars; cohorts → a shaded SummaryTable. Each sits in the
 * analytics kit's `ChartCard` (the time axis drawn left to right in every language, bars that
 * draw in place under reduced motion), says itself in one sentence for screen readers, and keeps
 * "Show as table" under it. A legend only for two or more series; a gap stays a gap.
 */

type Of<K extends ReportData["key"]> = Extract<ReportData, { key: K }>;

/** A translated sentence with one inline link: the catalog text marks its place as `{link}`. */
function Linked({ text, children }: { text: string; children: ReactNode }) {
  const [before, after = ""] = text.split("{link}");
  return (
    <>
      {before}
      {children}
      {after}
    </>
  );
}

export function ReportChart({
  data,
  title,
  table,
  headerOf,
}: {
  data: ReportData;
  /** The report's title, in the UI language: the chart card's title. */
  title: string;
  table: ReportTable;
  /** A table column's header in the UI language. */
  headerOf?: (column: ReportColumn) => string;
}) {
  const t = useT();
  return (
    <div className="space-y-3">
      <ChartBody data={data} title={title} />
      <InlineDisclosure
        className="type-small"
        defaultExpanded={data.key === "enrollment_funnel"}
        label={t("console.ops.reports.showAsTable")}
        triggerClassName="text-muted print:hidden"
      >
        <div className="mt-2">
          <ReportDataTable caption={title} headerOf={headerOf} table={table} />
        </div>
      </InlineDisclosure>
    </div>
  );
}

function ChartBody({ data, title }: { data: ReportData; title: string }) {
  const t = useT();
  switch (data.key) {
    case "attendance":
      return (
        <Panel title={title}>
          <p className="type-small text-muted">
            <Linked text={t("console.ops.reports.chart.attendanceNote", { link: "{link}" })}>
              <Link
                className="text-link underline-offset-4 hover:underline"
                to="/attendance/analytics"
              >
                {t("console.ops.reports.chart.attendanceLink")}
              </Link>
            </Linked>
          </p>
        </Panel>
      );
    case "revenue":
      return <RevenueChart data={data} title={title} />;
    case "arrears":
      return <ArrearsChart data={data} title={title} />;
    case "retention":
      return <RetentionChart data={data} title={title} />;
    case "coach_utilisation":
      return <CoachChart data={data} title={title} />;
    case "venue_occupancy":
      return <VenueChart data={data} title={title} />;
    case "enrollment_funnel":
      return <FunnelChart data={data} title={title} />;
  }
}

function RevenueChart({ data, title }: { data: Of<"revenue">; title: string }) {
  const t = useT();
  const f = useMetricFormat();
  const money = data.invoiced.currency;
  const legend = [
    { label: t("console.ops.reports.chart.invoiced"), color: SERIES[0] },
    { label: t("console.ops.reports.chart.collected"), color: SERIES[1] },
  ];
  const empty = data.months.every((m) => m.invoicedMinor === 0 && m.collectedMinor === 0);
  return (
    <div className="space-y-3">
      <ChartCard
        emptyHint={t("console.ops.reports.chart.noRevenueWhy")}
        emptyTitle={t("console.ops.reports.chart.noRevenue")}
        isEmpty={empty}
        legend={legend}
        summary={t("console.ops.reports.chart.revenueSummary", {
          invoiced: f.value(data.invoiced.amountMinor, "money", money),
          collected: f.value(data.collected.amountMinor, "money", money),
          months: data.months.length,
        })}
        title={title}
      >
        <BilledCollectedChart
          billed={{ key: "invoiced", label: legend[0]!.label }}
          collected={{ key: "collected", label: legend[1]!.label }}
          currency={money}
          data={revenueRows(data.months, formatMonth)}
          height={260}
          x="month"
        />
      </ChartCard>
      <p className="type-small text-muted">
        <Linked text={t("console.ops.reports.chart.revenueNote", { link: "{link}" })}>
          <Link className="text-link underline-offset-4 hover:underline" to={data.pnlHref}>
            {t("console.ops.reports.chart.pnlLink")}
          </Link>
        </Linked>
      </p>
    </div>
  );
}

function ArrearsChart({ data, title }: { data: Of<"arrears">; title: string }) {
  const t = useT();
  const f = useMetricFormat();
  const { buckets, currency, totalMinor } = data.ageing;
  const word = (b: { id: string; label: string }) => t.dynamic(bucketKey(b.id), b.label);
  const top = topBy(buckets, (b) => b.amountMinor);
  return (
    <ChartCard
      emptyHint={t("console.ops.reports.view.nothingOverdueWhy")}
      emptyTitle={t("console.ops.reports.view.nothingOverdue")}
      isEmpty={totalMinor === 0}
      summary={
        top
          ? t("console.ops.reports.chart.arrearsSummary", {
              total: f.value(totalMinor, "money", currency),
              invoices: bucketInvoices(buckets),
              bucket: word(top),
              amount: f.value(top.amountMinor, "money", currency),
            })
          : t("console.ops.reports.chart.arrearsLabel")
      }
      title={title}
    >
      <BarsChart
        currency={currency}
        data={bucketRows(buckets, word)}
        height={220}
        kind="money"
        series={[{ key: "amount", label: t("console.ops.reports.chart.overdue") }]}
        x="bucket"
      />
    </ChartCard>
  );
}

function RetentionChart({ data, title }: { data: Of<"retention">; title: string }) {
  const t = useT();
  const f = useMetricFormat();
  const rows = churnRows(data.churn, formatMonth);
  const top = topBy(data.churn, (c) => c.churnRate);
  return (
    <div className="space-y-6">
      <ChartCard
        emptyHint={t("console.ops.reports.chart.noChurnWhy")}
        emptyTitle={t("console.ops.reports.chart.noChurn")}
        isEmpty={!hasRates(rows)}
        summary={
          top
            ? t("console.ops.reports.chart.churnSummary", {
                month: formatMonth(top.month),
                rate: f.value(top.churnRate, "percent"),
              })
            : t("console.ops.reports.chart.churnLabel")
        }
        title={title}
      >
        <BarsChart
          data={rows}
          height={200}
          kind="percent"
          series={[{ key: "rate", label: t("console.ops.reports.chart.churn") }]}
          x="name"
        />
      </ChartCard>
      <CohortGrid cohorts={data.cohorts} months={data.months} />
    </div>
  );
}

function CoachChart({ data, title }: { data: Of<"coach_utilisation">; title: string }) {
  const t = useT();
  const f = useMetricFormat();
  const top = topBy(data.rows, (r) => r.utilisation);
  return (
    <ChartCard
      description={t("console.ops.reports.chart.capacityNote", { weeks: data.weeks })}
      emptyHint={t("console.ops.reports.chart.noSessionsWhy")}
      emptyTitle={t("console.ops.reports.chart.noSessions")}
      isEmpty={data.rows.length === 0}
      summary={
        top
          ? t("console.ops.reports.chart.utilisationSummary", {
              name: top.name,
              rate: f.value(top.utilisation, "percent"),
              count: data.rows.length,
            })
          : t("console.ops.reports.chart.utilisationLabel")
      }
      title={title}
    >
      <BarsChart
        horizontal
        data={rateRows(
          data.rows,
          (r) => r.name,
          (r) => r.utilisation,
        )}
        height={barsHeight(data.rows.length)}
        kind="percent"
        series={[{ key: "rate", label: t("console.ops.reports.chart.utilisation") }]}
        x="name"
      />
    </ChartCard>
  );
}

function VenueChart({ data, title }: { data: Of<"venue_occupancy">; title: string }) {
  const t = useT();
  const f = useMetricFormat();
  const top = topBy(data.rows, (r) => r.occupancy);
  return (
    <div className="space-y-3">
      <ChartCard
        emptyHint={t("console.ops.reports.chart.noDeliveredWhy")}
        emptyTitle={t("console.ops.reports.chart.noDelivered")}
        isEmpty={data.rows.length === 0}
        summary={
          top
            ? t("console.ops.reports.chart.occupancySummary", {
                venue: top.venue,
                rate: f.value(top.occupancy, "percent"),
                count: data.rows.length,
              })
            : t("console.ops.reports.chart.occupancyLabel")
        }
        title={title}
      >
        <BarsChart
          horizontal
          data={rateRows(
            data.rows,
            (r) => r.venue,
            (r) => r.occupancy,
          )}
          height={barsHeight(data.rows.length)}
          kind="percent"
          series={[{ key: "rate", label: t("console.ops.reports.chart.occupancy") }]}
          x="name"
        />
      </ChartCard>
      <p className="type-small text-muted">
        <Linked text={t("console.ops.reports.chart.occupancyNote", { link: "{link}" })}>
          <Link className="text-link underline-offset-4 hover:underline" to={data.facilitiesHref}>
            {t("console.ops.reports.chart.facilitiesLink")}
          </Link>
        </Linked>
      </p>
    </div>
  );
}

function FunnelChart({ data, title }: { data: Of<"enrollment_funnel">; title: string }) {
  const t = useT();
  const f = useMetricFormat();
  const steps = data.funnel.steps;
  const ends = funnelEnds(steps);
  return (
    <ChartCard
      emptyHint={t("console.ops.reports.chart.noLeadsWhy")}
      emptyTitle={t("console.ops.reports.chart.noLeads")}
      isEmpty={!hasFunnelFigures(steps)}
      summary={t("console.analytics.overview.funnelSummary", {
        leads: ends.leads,
        won: ends.won,
        rate: f.value(data.funnel.overall, "percent"),
      })}
      title={title}
    >
      <BarsChart
        horizontal
        data={funnelChartRows(steps, (s) =>
          t.dynamic(`console.enrollment.domain.leadStage.${s.id}`, s.label),
        )}
        height={barsHeight(steps.length, 48)}
        series={[{ key: "reached", label: t("console.analytics.series.reached") }]}
        x="step"
      />
    </ChartCard>
  );
}

export function ArrearsPayers({ data }: { data: Of<"arrears"> }) {
  const t = useT();
  return (
    <ReportDataTable
      caption={t("console.ops.reports.chart.overdueByPayer")}
      table={{
        currency: data.ageing.currency,
        columns: [
          { key: "p", label: t("console.ops.reports.chart.payer"), kind: "text" },
          { key: "a", label: t("console.ops.reports.chart.athletes"), kind: "text" },
          { key: "d", label: t("console.ops.reports.chart.oldest"), kind: "text" },
          { key: "m", label: t("console.ops.reports.chart.amountDue"), kind: "money" },
        ],
        rows: data.payers.map((p) => [
          p.payerName,
          p.athleteNames.join(", "),
          t("console.ops.reports.chart.days", { count: p.oldestDaysOverdue }),
          p.amountDue.amountMinor,
        ]),
      }}
    />
  );
}
