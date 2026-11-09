import { EmptyState } from "@/components/platform/empty-state";
import type { ReportData } from "@academorix/api";
import { currencyExponent, formatMoney } from "@academorix/domain";
import { BarChart } from "@heroui-pro/react/bar-chart";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { useT } from "@/lib/i18n";

import { formatMonth } from "../format";
import { Legend, pct, ReportDataTable, SERIES_COLOR } from "./kit";

/*
 * One chart per report, chosen by the data's job (dataviz): magnitude over time → bars per
 * month; composition by bucket → bars in bucket order; share per entity → one-series bars;
 * a funnel → proportional bars; cohorts → a sequential-shaded table. One axis each, fixed
 * series colours, a legend only for two or more series.
 */

const pctTick = (v: number) => `${v}%`;
const toPct = (x: number | null) => (x === null ? 0 : Math.round(x * 1000) / 10);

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

export function ReportChart({ data, currency }: { data: ReportData; currency: string }) {
  const t = useT();
  const major = (minor: number) => minor / 10 ** currencyExponent(currency);
  const moneyFmt = (v: number | string) =>
    formatMoney({
      amountMinor: Math.round(Number(v) * 10 ** currencyExponent(currency)),
      currency,
    });

  switch (data.key) {
    case "attendance":
      return (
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
      );

    case "revenue":
      return (
        <>
          <BarChart
            aria-label={t("console.ops.reports.chart.revenueLabel")}
            data={data.months.map((m) => ({
              month: formatMonth(m.month),
              invoiced: major(m.invoicedMinor),
              collected: major(m.collectedMinor),
            }))}
            height={260}
          >
            <BarChart.Grid vertical={false} />
            <BarChart.XAxis dataKey="month" />
            <BarChart.YAxis width={64} />
            <BarChart.Bar
              dataKey="invoiced"
              fill={SERIES_COLOR[0]}
              name={t("console.ops.reports.chart.invoiced")}
              radius={[4, 4, 0, 0]}
            />
            <BarChart.Bar
              dataKey="collected"
              fill={SERIES_COLOR[2]}
              name={t("console.ops.reports.chart.collected")}
              radius={[4, 4, 0, 0]}
            />
            <BarChart.Tooltip content={<BarChart.TooltipContent valueFormatter={moneyFmt} />} />
          </BarChart>
          <Legend
            items={[
              { label: t("console.ops.reports.chart.invoiced"), color: SERIES_COLOR[0] },
              { label: t("console.ops.reports.chart.collected"), color: SERIES_COLOR[2] },
            ]}
          />
          <p className="type-small mt-3 text-muted">
            <Linked text={t("console.ops.reports.chart.revenueNote", { link: "{link}" })}>
              <Link className="text-link underline-offset-4 hover:underline" to={data.pnlHref}>
                {t("console.ops.reports.chart.pnlLink")}
              </Link>
            </Linked>
          </p>
        </>
      );

    case "arrears":
      return (
        <BarChart
          aria-label={t("console.ops.reports.chart.arrearsLabel")}
          data={data.ageing.buckets.map((b) => ({
            bucket: b.label,
            amount: major(b.amountMinor),
            count: b.count,
          }))}
          height={220}
        >
          <BarChart.Grid vertical={false} />
          <BarChart.XAxis dataKey="bucket" />
          <BarChart.YAxis width={64} />
          <BarChart.Bar
            dataKey="amount"
            fill={SERIES_COLOR[0]}
            name={t("console.ops.reports.chart.overdue")}
            radius={[4, 4, 0, 0]}
          />
          <BarChart.Tooltip content={<BarChart.TooltipContent valueFormatter={moneyFmt} />} />
        </BarChart>
      );

    case "retention":
      return (
        <div className="space-y-6">
          <BarChart
            aria-label={t("console.ops.reports.chart.churnLabel")}
            data={data.churn.map((c) => ({
              month: formatMonth(c.month),
              churn: toPct(c.churnRate),
            }))}
            height={200}
          >
            <BarChart.Grid vertical={false} />
            <BarChart.XAxis dataKey="month" />
            <BarChart.YAxis tickFormatter={pctTick} width={44} />
            <BarChart.Bar
              dataKey="churn"
              fill={SERIES_COLOR[2]}
              name={t("console.ops.reports.chart.churn")}
              radius={[4, 4, 0, 0]}
            />
            <BarChart.Tooltip
              content={<BarChart.TooltipContent valueFormatter={(v: number | string) => `${v}%`} />}
            />
          </BarChart>
          <CohortGrid data={data} />
        </div>
      );

    case "coach_utilisation":
      return data.rows.length ? (
        <>
          <BarChart
            aria-label={t("console.ops.reports.chart.utilisationLabel")}
            data={data.rows.map((r) => ({ coach: r.name, utilisation: toPct(r.utilisation) }))}
            height={240}
          >
            <BarChart.Grid vertical={false} />
            <BarChart.XAxis dataKey="coach" interval={0} tick={{ fontSize: 11 }} />
            <BarChart.YAxis tickFormatter={pctTick} width={44} />
            <BarChart.Bar
              dataKey="utilisation"
              fill={SERIES_COLOR[0]}
              name={t("console.ops.reports.chart.utilisation")}
              radius={[4, 4, 0, 0]}
            />
            <BarChart.Tooltip
              content={<BarChart.TooltipContent valueFormatter={(v: number | string) => `${v}%`} />}
            />
          </BarChart>
          <p className="type-small mt-2 text-muted">
            {t("console.ops.reports.chart.capacityNote", { weeks: data.weeks })}
          </p>
        </>
      ) : (
        <EmptyState
          illustration="empty-schedule"
          title={t("console.ops.reports.chart.noSessions")}
          why={t("console.ops.reports.chart.noSessionsWhy")}
        />
      );

    case "venue_occupancy":
      return data.rows.length ? (
        <>
          <BarChart
            aria-label={t("console.ops.reports.chart.occupancyLabel")}
            data={data.rows.map((r) => ({
              venue: r.venue,
              occupancy: toPct(r.occupancy),
            }))}
            height={240}
            layout="vertical"
          >
            <BarChart.Grid horizontal={false} />
            <BarChart.XAxis tickFormatter={pctTick} type="number" />
            <BarChart.YAxis dataKey="venue" type="category" width={200} tick={{ fontSize: 11 }} />
            <BarChart.Bar
              dataKey="occupancy"
              fill={SERIES_COLOR[0]}
              name={t("console.ops.reports.chart.occupancy")}
              radius={[0, 4, 4, 0]}
            />
            <BarChart.Tooltip
              content={<BarChart.TooltipContent valueFormatter={(v: number | string) => `${v}%`} />}
            />
          </BarChart>
          <p className="type-small mt-2 text-muted">
            <Linked text={t("console.ops.reports.chart.occupancyNote", { link: "{link}" })}>
              <Link
                className="text-link underline-offset-4 hover:underline"
                to={data.facilitiesHref}
              >
                {t("console.ops.reports.chart.facilitiesLink")}
              </Link>
            </Linked>
          </p>
        </>
      ) : (
        <EmptyState
          title={t("console.ops.reports.chart.noDelivered")}
          why={t("console.ops.reports.chart.noDeliveredWhy")}
        />
      );

    case "enrollment_funnel": {
      const top = data.funnel.steps[0]?.reached ?? 0;
      return top ? (
        <ol className="space-y-2">
          {data.funnel.steps.map((s) => (
            <li key={s.id} className="grid grid-cols-[8rem_1fr_6rem] items-center gap-3 type-small">
              <span>{s.label}</span>
              <span className="h-5 rounded-e-[4px] bg-surface-secondary">
                <span
                  className="block h-5 rounded-e-[4px]"
                  style={{ width: `${(s.reached / top) * 100}%`, background: SERIES_COLOR[0] }}
                />
              </span>
              <span className="type-data text-end">
                {s.reached}
                {s.conversion !== null ? (
                  <span className="text-muted"> · {pct(s.conversion)}</span>
                ) : null}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <EmptyState
          title={t("console.ops.reports.chart.noLeads")}
          why={t("console.ops.reports.chart.noLeadsWhy")}
        />
      );
    }
  }
}

/** Retention cohorts: a sequential single-hue shade per cell, the number always printed. */
function CohortGrid({ data }: { data: ReportData & { key: "retention" } }) {
  const t = useT();
  return (
    <div className="overflow-x-auto">
      <table className="type-data w-full min-w-[520px] type-small">
        <caption className="type-small mb-2 text-start text-muted">
          {t("console.ops.reports.chart.cohortCaption")}
        </caption>
        <thead>
          <tr className="type-caption text-muted">
            <th className="py-1 text-start font-semibold" scope="col">
              {t("console.ops.reports.chart.cohort")}
            </th>
            <th className="py-1 text-end font-semibold" scope="col">
              {t("console.ops.reports.chart.size")}
            </th>
            {data.months.map((_, i) => (
              <th key={i} className="py-1 text-end font-semibold" scope="col">
                {i === 0 ? t("console.ops.reports.chart.month0") : `+${i}`}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.cohorts.map((c) => (
            <tr key={c.cohort} className="border-t border-separator">
              <th className="py-1 text-start font-normal" scope="row">
                {c.cohort === "earlier"
                  ? t("console.ops.reports.chart.joinedEarlier")
                  : formatMonth(c.cohort)}
              </th>
              <td className="py-1 text-end">{c.size}</td>
              {data.months.map((_, i) => {
                const v = c.retained[i];
                return (
                  <td
                    key={i}
                    className="py-1 text-end"
                    style={
                      v === undefined || v === null
                        ? undefined
                        : {
                            background: `color-mix(in oklab, var(--chart-1) ${Math.round(v * 45)}%, transparent)`,
                          }
                    }
                  >
                    {v === undefined ? "" : pct(v)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ArrearsPayers({ data }: { data: ReportData & { key: "arrears" } }) {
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
