import type { ReportData } from "@academorix/api";
import { currencyExponent, formatMoney } from "@academorix/domain";
import { BarChart } from "@heroui-pro/react/bar-chart";
import { Link } from "react-router";

import { formatMonth } from "../format";
import { EmptyNote } from "../ui";
import { Legend, pct, ReportDataTable, SERIES_COLOR } from "./kit";

/*
 * One chart per report, chosen by the data's job (dataviz): magnitude over time → bars per
 * month; composition by bucket → bars in bucket order; share per entity → one-series bars;
 * a funnel → proportional bars; cohorts → a sequential-shaded table. One axis each, fixed
 * series colours, a legend only for two or more series.
 */

const pctTick = (v: number) => `${v}%`;
const toPct = (x: number | null) => (x === null ? 0 : Math.round(x * 1000) / 10);

export function ReportChart({ data, currency }: { data: ReportData; currency: string }) {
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
          The full attendance breakdown lives in{" "}
          <Link className="text-link underline-offset-4 hover:underline" to="/attendance/analytics">
            Attendance analytics
          </Link>
          .
        </p>
      );

    case "revenue":
      return (
        <>
          <BarChart
            aria-label="Invoiced and collected per month"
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
              name="Invoiced"
              radius={[4, 4, 0, 0]}
            />
            <BarChart.Bar
              dataKey="collected"
              fill={SERIES_COLOR[2]}
              name="Collected"
              radius={[4, 4, 0, 0]}
            />
            <BarChart.Tooltip content={<BarChart.TooltipContent valueFormatter={moneyFmt} />} />
          </BarChart>
          <Legend
            items={[
              { label: "Invoiced", color: SERIES_COLOR[0] },
              { label: "Collected", color: SERIES_COLOR[2] },
            ]}
          />
          <p className="type-small mt-3 text-muted">
            Cash in vs billed. For revenue net of VAT, refunds and costs, see the{" "}
            <Link className="text-link underline-offset-4 hover:underline" to={data.pnlHref}>
              Finance overview (P&amp;L)
            </Link>
            .
          </p>
        </>
      );

    case "arrears":
      return (
        <BarChart
          aria-label="Overdue balance by days late"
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
            name="Overdue"
            radius={[4, 4, 0, 0]}
          />
          <BarChart.Tooltip content={<BarChart.TooltipContent valueFormatter={moneyFmt} />} />
        </BarChart>
      );

    case "retention":
      return (
        <div className="space-y-6">
          <BarChart
            aria-label="Churn per month"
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
              name="Churn"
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
            aria-label="Utilisation per coach"
            data={data.rows.map((r) => ({ coach: r.name, utilisation: toPct(r.utilisation) }))}
            height={240}
          >
            <BarChart.Grid vertical={false} />
            <BarChart.XAxis dataKey="coach" interval={0} tick={{ fontSize: 11 }} />
            <BarChart.YAxis tickFormatter={pctTick} width={44} />
            <BarChart.Bar
              dataKey="utilisation"
              fill={SERIES_COLOR[0]}
              name="Utilisation"
              radius={[4, 4, 0, 0]}
            />
            <BarChart.Tooltip
              content={<BarChart.TooltipContent valueFormatter={(v: number | string) => `${v}%`} />}
            />
          </BarChart>
          <p className="type-small mt-2 text-muted">
            Capacity is a weekly session allowance per role (head coach 12, coach 10, assistant 8) ×{" "}
            {data.weeks} weeks.
          </p>
        </>
      ) : (
        <EmptyNote illustration="empty-schedule" title="No sessions in this period" />
      );

    case "venue_occupancy":
      return data.rows.length ? (
        <>
          <BarChart
            aria-label="Occupancy per venue"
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
              name="Occupancy"
              radius={[0, 4, 4, 0]}
            />
            <BarChart.Tooltip
              content={<BarChart.TooltipContent valueFormatter={(v: number | string) => `${v}%`} />}
            />
          </BarChart>
          <p className="type-small mt-2 text-muted">
            Athletes who turned up ÷ squad capacity, per delivered home session. Hours booked vs
            open per space is in{" "}
            <Link className="text-link underline-offset-4 hover:underline" to={data.facilitiesHref}>
              Facilities
            </Link>
            .
          </p>
        </>
      ) : (
        <EmptyNote title="No delivered sessions in this period" />
      );

    case "enrollment_funnel": {
      const top = data.funnel.steps[0]?.reached ?? 0;
      return top ? (
        <ol className="space-y-2">
          {data.funnel.steps.map((s) => (
            <li key={s.id} className="grid grid-cols-[8rem_1fr_6rem] items-center gap-3 text-sm">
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
        <EmptyNote title="No leads in this period" />
      );
    }
  }
}

/** Retention cohorts: a sequential single-hue shade per cell, the number always printed. */
function CohortGrid({ data }: { data: ReportData & { key: "retention" } }) {
  return (
    <div className="overflow-x-auto">
      <table className="type-data w-full min-w-[520px] text-sm">
        <caption className="type-small mb-2 text-start text-muted">
          Share still training at each month-end, by the month they joined
        </caption>
        <thead>
          <tr className="text-xs text-muted">
            <th className="py-1 text-start font-semibold" scope="col">
              Cohort
            </th>
            <th className="py-1 text-end font-semibold" scope="col">
              Size
            </th>
            {data.months.map((_, i) => (
              <th key={i} className="py-1 text-end font-semibold" scope="col">
                {i === 0 ? "Month 0" : `+${i}`}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.cohorts.map((c) => (
            <tr key={c.cohort} className="border-t border-separator">
              <th className="py-1 text-start font-normal" scope="row">
                {c.cohort === "earlier" ? "Joined earlier" : formatMonth(c.cohort)}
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
  return (
    <ReportDataTable
      caption="Overdue by payer"
      table={{
        currency: data.ageing.currency,
        columns: [
          { key: "p", label: "Payer", kind: "text" },
          { key: "a", label: "Athletes", kind: "text" },
          { key: "d", label: "Oldest", kind: "text" },
          { key: "m", label: "Amount due", kind: "money" },
        ],
        rows: data.payers.map((p) => [
          p.payerName,
          p.athleteNames.join(", "),
          `${p.oldestDaysOverdue} days`,
          p.amountDue.amountMinor,
        ]),
      }}
    />
  );
}
