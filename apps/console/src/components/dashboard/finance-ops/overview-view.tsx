import type { PnlFigures } from "@academorix/domain";
import { useFinanceOverview, useFinanceSetup } from "@academorix/api/react";
import { currencyExponent, formatMoney } from "@academorix/domain";
import { BarChart } from "@heroui-pro/react/bar-chart";
import { Chip } from "@heroui/react";
import { useState } from "react";

import { useT } from "@/lib/i18n";
import { useAcademyDefaults } from "@/lib/use-academy-defaults";

import { KpiStrip, MetricKpi } from "../analytics";
import { ModuleChip } from "../crud";
import { PageShell, ViewSwitcher } from "../layout";
import { ErrorNote, Panel, KpiSkeleton } from "../ui";
import { Bound, NoAccess } from "../commerce/kit";
import { useFinanceCan, useMonthLabel } from "./kit";

/*
 * /finance/overview — a P&L-style view per branch and period, read straight off the
 * double-entry ledger (revenue − refunds − expenses − payroll). Revenue is recognised
 * when an invoice is issued; expenses when approved; payroll when a run is approved.
 * Nothing here is stored — every figure is a sum of ledger entries.
 */

type Preset = "month" | "last" | "quarter" | "ytd";
const iso = (d: Date) => d.toISOString().slice(0, 10);
function range(p: Preset, now = new Date()): { from: string; to: string } {
  const y = now.getUTCFullYear();
  const mo = now.getUTCMonth();
  const start = (months: number) => iso(new Date(Date.UTC(y, mo - months, 1)));
  const end = (months: number) => iso(new Date(Date.UTC(y, mo - months + 1, 0)));
  if (p === "month") return { from: start(0), to: end(0) };
  if (p === "last") return { from: start(1), to: end(1) };
  if (p === "quarter") return { from: start(2), to: end(0) };
  return { from: `${y}-01-01`, to: end(0) };
}

const SERIES = [
  { key: "revenue", label: "console.finance.overview.revenue", color: "var(--chart-3)" },
  { key: "refunds", label: "console.finance.overview.refunds", color: "var(--warning)" },
  { key: "expenses", label: "console.finance.overview.expenses", color: "var(--muted)" },
  { key: "payroll", label: "console.finance.overview.payroll", color: "var(--chart-1)" },
] as const;

export function FinanceOverviewView() {
  const t = useT();
  const monthLabel = useMonthLabel();
  const allowed = useFinanceCan("finance.manage");
  const setup = useFinanceSetup();
  const academy = useAcademyDefaults();
  const [preset, setPreset] = useState<Preset>("quarter");
  const [branch, setBranch] = useState<string | null>(null);
  const q = useFinanceOverview({ ...range(preset), branchId: branch }, allowed.can);

  if (!allowed.can)
    return (
      <PageShell title={t("console.finance.overview.title")} variant="list">
        <NoAccess what={t("console.finance.overview.noAccessWhat")} />
      </PageShell>
    );

  const o = q.data;
  const cur = o?.report.currency ?? setup.data?.currency ?? academy.currency;
  const m = (n: number) => formatMoney({ amountMinor: n, currency: cur });
  const major = (n: number) => n / 10 ** currencyExponent(cur);
  const total = o?.report.total;

  return (
    <PageShell
      actions={<ModuleChip module="M11" status="live" />}
      description={t("console.finance.overview.description")}
      filters={
        <div className="w-64">
          <Bound
            field={{
              name: "branch",
              label: t("console.finance.overview.branch"),
              kind: "select",
              options: [
                { id: "", label: t("console.finance.overview.allBranches") },
                ...(setup.data?.branches ?? []).map((b) => ({ id: b.id, label: b.name })),
              ],
            }}
            value={branch ?? ""}
            onChange={(v) => setBranch((v as string) || null)}
          />
        </div>
      }
      filterCount={branch ? 1 : 0}
      title={t("console.finance.overview.title")}
      variant="list"
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <ViewSwitcher
            ariaLabel={t("console.finance.overview.period")}
            options={[
              { id: "month", label: t("console.finance.overview.preset.month") },
              { id: "last", label: t("console.finance.overview.preset.last") },
              { id: "quarter", label: t("console.finance.overview.preset.quarter") },
              { id: "ytd", label: t("console.finance.overview.preset.ytd") },
            ]}
            value={preset}
            onChange={(v: string) => setPreset(v as Preset)}
          />
          {o ? (
            <Chip color={o.ledgerBalanced ? "success" : "danger"} size="sm" variant="soft">
              <Chip.Label>
                {o.ledgerBalanced
                  ? t("console.finance.overview.ledgerBalanced")
                  : t("console.finance.overview.ledgerUnbalanced")}{" "}
                · {t("console.finance.overview.transactions", { count: o.transactions })}
              </Chip.Label>
            </Chip>
          ) : null}
        </div>

        {q.isError ? (
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        ) : !o || !total ? (
          <KpiSkeleton label={t("console.finance.overview.loading")} rows={8} />
        ) : (
          <>
            <KpiStrip label={t("console.finance.overview.kpiLabel")}>
              <MetricKpi
                currency={cur}
                kind="money"
                label={t("console.finance.overview.revenue")}
                value={total.revenueMinor}
                detail={t("console.finance.overview.revenueDetail")}
              />
              <MetricKpi
                currency={cur}
                kind="money"
                label={t("console.finance.overview.refunds")}
                value={total.refundsMinor}
              />
              <MetricKpi
                currency={cur}
                kind="money"
                label={t("console.finance.overview.expenses")}
                value={total.expensesMinor}
                detail={
                  o.pendingApproval
                    ? t("console.finance.overview.awaitingApproval", { count: o.pendingApproval })
                    : undefined
                }
                tone={o.pendingApproval ? "warning" : undefined}
              />
              <MetricKpi
                currency={cur}
                kind="money"
                label={t("console.finance.overview.payroll")}
                value={total.payrollMinor}
              />
              <MetricKpi
                currency={cur}
                kind="money"
                label={t("console.finance.overview.net")}
                value={total.netMinor}
                tone={total.netMinor < 0 ? "danger" : undefined}
                detail={
                  total.netMinor < 0
                    ? t("console.finance.overview.loss")
                    : t("console.finance.overview.profit")
                }
              />
            </KpiStrip>

            <Panel
              description={t("console.finance.overview.chartDescription")}
              title={t("console.finance.overview.chartTitle")}
            >
              {o.report.months.length ? (
                <>
                  <BarChart
                    aria-label={t("console.finance.overview.chartAria")}
                    data={o.report.months.map((x) => ({
                      month: monthLabel(x.month),
                      revenue: major(x.revenueMinor),
                      refunds: major(x.refundsMinor),
                      expenses: major(x.expensesMinor),
                      payroll: major(x.payrollMinor),
                    }))}
                    height={260}
                  >
                    <BarChart.Grid vertical={false} />
                    <BarChart.XAxis dataKey="month" />
                    <BarChart.YAxis width={64} />
                    {SERIES.map((s) => (
                      <BarChart.Bar
                        key={s.key}
                        dataKey={s.key}
                        fill={s.color}
                        name={t(s.label)}
                        radius={[4, 4, 0, 0]}
                      />
                    ))}
                    <BarChart.Tooltip
                      content={
                        <BarChart.TooltipContent
                          valueFormatter={(v: number | string) =>
                            formatMoney({
                              amountMinor: Math.round(Number(v) * 10 ** currencyExponent(cur)),
                              currency: cur,
                            })
                          }
                        />
                      }
                    />
                  </BarChart>
                  <ul aria-hidden className="type-small mt-2 flex flex-wrap gap-4 text-muted">
                    {SERIES.map((s) => (
                      <li key={s.key} className="inline-flex items-center gap-1.5">
                        <span
                          className="inline-block size-2.5 rounded-sm"
                          style={{ background: s.color }}
                        />
                        {t(s.label)}
                      </li>
                    ))}
                  </ul>
                  <PnlTable
                    caption={t("console.finance.overview.perMonth")}
                    first={t("console.finance.overview.month")}
                    m={m}
                    rows={o.report.months.map((x) => ({
                      key: x.month,
                      label: monthLabel(x.month),
                      f: x,
                    }))}
                  />
                </>
              ) : (
                <p className="text-muted">{t("console.finance.overview.noPostings")}</p>
              )}
            </Panel>

            <div className="grid gap-6 lg:grid-cols-3">
              <Panel
                className="lg:col-span-2"
                description={t("console.finance.overview.byBranchDescription")}
                title={t("console.finance.overview.byBranch")}
              >
                <PnlTable
                  caption={t("console.finance.overview.perBranch")}
                  first={t("console.finance.overview.branch")}
                  m={m}
                  rows={o.report.branches.map((b) => ({
                    key: b.branchId ?? "none",
                    label: b.branchId
                      ? (o.branchNames[b.branchId] ?? b.branchId)
                      : t("console.finance.overview.unattributed"),
                    f: b,
                  }))}
                  visible
                />
              </Panel>
              <Panel title={t("console.finance.overview.byCategory")}>
                {o.report.expensesByCategory.length ? (
                  <ul className="space-y-1.5">
                    {o.report.expensesByCategory.map((c) => (
                      <li
                        key={c.account}
                        className="flex items-center justify-between gap-3 text-sm"
                      >
                        <span>{humanCategory(c.account)}</span>
                        <span className="type-data">{m(c.amountMinor)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-muted">{t("console.finance.overview.noExpenses")}</p>
                )}
                <dl className="type-small mt-4 space-y-1 border-t border-separator pt-3">
                  <div className="flex justify-between">
                    <dt className="text-muted">{t("console.finance.overview.payables")}</dt>
                    <dd className="type-data">{m(o.payables.amountMinor)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted">{t("console.finance.overview.wagesPayable")}</dt>
                    <dd className="type-data">{m(o.wagesPayable.amountMinor)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted">{t("console.finance.overview.vatInput")}</dt>
                    <dd className="type-data">{m(o.vatInput.amountMinor)}</dd>
                  </div>
                </dl>
              </Panel>
            </div>
          </>
        )}
      </div>
    </PageShell>
  );
}

const humanCategory = (account: string) => {
  const s = account.replace(/^expense:/, "").replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
};

function PnlTable({
  caption,
  first,
  rows,
  m,
  visible,
}: {
  caption: string;
  first: string;
  rows: readonly { key: string; label: string; f: PnlFigures }[];
  m: (n: number) => string;
  visible?: boolean;
}) {
  const t = useT();
  const table = (
    <div className="overflow-x-auto">
      <table className="type-data mt-2 w-full min-w-[520px] text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="text-xs text-muted">
            {[
              first,
              t("console.finance.overview.revenue"),
              t("console.finance.overview.refunds"),
              t("console.finance.overview.expenses"),
              t("console.finance.overview.payroll"),
              t("console.finance.overview.net"),
            ].map((h, i) => (
              <th
                key={h}
                className={i ? "py-1 text-end font-semibold" : "py-1 text-start font-semibold"}
                scope="col"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-t border-separator">
              <th className="py-1.5 text-start font-normal" scope="row">
                {r.label}
              </th>
              <td className="py-1.5 text-end">{m(r.f.revenueMinor)}</td>
              <td className="py-1.5 text-end">{m(r.f.refundsMinor)}</td>
              <td className="py-1.5 text-end">{m(r.f.expensesMinor)}</td>
              <td className="py-1.5 text-end">{m(r.f.payrollMinor)}</td>
              <td
                className={
                  r.f.netMinor < 0
                    ? "py-1.5 text-end font-semibold text-danger"
                    : "py-1.5 text-end font-semibold"
                }
              >
                {m(r.f.netMinor)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  if (visible) return table;
  return (
    <details className="mt-2 text-sm">
      <summary className="type-small cursor-pointer text-muted select-none">
        {t("console.finance.overview.showTable")}
      </summary>
      {table}
    </details>
  );
}
