import type { PnlFigures } from "@academorix/domain";
import { useFinanceOverview, useFinanceSetup } from "@academorix/api/react";
import { currencyExponent, formatMoney } from "@academorix/domain";
import { BarChart } from "@heroui-pro/react/bar-chart";
import { Chip } from "@heroui/react";
import { useState } from "react";

import { KpiStrip, MetricKpi } from "../analytics";
import { ModuleChip } from "../crud";
import { PageShell, ViewSwitcher } from "../layout";
import { ErrorNote, Panel, RowsSkeleton } from "../ui";
import { Bound, NoAccess } from "../commerce/kit";
import { monthLabel, useFinanceCan } from "./kit";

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
  { key: "revenue", label: "Revenue", color: "var(--chart-3)" },
  { key: "refunds", label: "Refunds", color: "var(--warning)" },
  { key: "expenses", label: "Expenses", color: "var(--muted)" },
  { key: "payroll", label: "Payroll", color: "var(--chart-1)" },
] as const;

export function FinanceOverviewView() {
  const allowed = useFinanceCan("finance.manage");
  const setup = useFinanceSetup();
  const [preset, setPreset] = useState<Preset>("quarter");
  const [branch, setBranch] = useState<string | null>(null);
  const q = useFinanceOverview({ ...range(preset), branchId: branch }, allowed.can);

  if (!allowed.can)
    return (
      <PageShell title="Finance overview" variant="list">
        <NoAccess what="finance reports" />
      </PageShell>
    );

  const o = q.data;
  const cur = o?.report.currency ?? setup.data?.currency ?? "AED";
  const m = (n: number) => formatMoney({ amountMinor: n, currency: cur });
  const major = (n: number) => n / 10 ** currencyExponent(cur);
  const t = o?.report.total;

  return (
    <PageShell
      actions={<ModuleChip module="M11" status="live" />}
      description="Revenue − refunds − expenses − payroll, per branch and month, from the double-entry ledger."
      filters={
        <div className="w-64">
          <Bound
            field={{
              name: "branch",
              label: "Branch",
              kind: "select",
              options: [
                { id: "", label: "All branches" },
                ...(setup.data?.branches ?? []).map((b) => ({ id: b.id, label: b.name })),
              ],
            }}
            value={branch ?? ""}
            onChange={(v) => setBranch((v as string) || null)}
          />
        </div>
      }
      filterCount={branch ? 1 : 0}
      title="Finance overview"
      variant="list"
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <ViewSwitcher
            ariaLabel="Period"
            options={[
              { id: "month", label: "This month" },
              { id: "last", label: "Last month" },
              { id: "quarter", label: "3 months" },
              { id: "ytd", label: "Year to date" },
            ]}
            value={preset}
            onChange={(v: string) => setPreset(v as Preset)}
          />
          {o ? (
            <Chip color={o.ledgerBalanced ? "success" : "danger"} size="sm" variant="soft">
              <Chip.Label>
                {o.ledgerBalanced ? "Ledger balanced" : "Ledger out of balance"} · {o.transactions}{" "}
                transactions
              </Chip.Label>
            </Chip>
          ) : null}
        </div>

        {q.isError ? (
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        ) : !o || !t ? (
          <RowsSkeleton label="Loading the P&L" rows={8} />
        ) : (
          <>
            <KpiStrip label="P&L figures">
              <MetricKpi
                currency={cur}
                kind="money"
                label="Revenue"
                value={t.revenueMinor}
                detail="Net of VAT and discounts"
              />
              <MetricKpi currency={cur} kind="money" label="Refunds" value={t.refundsMinor} />
              <MetricKpi
                currency={cur}
                kind="money"
                label="Expenses"
                value={t.expensesMinor}
                detail={o.pendingApproval ? `${o.pendingApproval} awaiting approval` : undefined}
                tone={o.pendingApproval ? "warning" : undefined}
              />
              <MetricKpi currency={cur} kind="money" label="Payroll" value={t.payrollMinor} />
              <MetricKpi
                currency={cur}
                kind="money"
                label="Net"
                value={t.netMinor}
                tone={t.netMinor < 0 ? "danger" : undefined}
                detail={t.netMinor < 0 ? "Loss" : "Profit"}
              />
            </KpiStrip>

            <Panel description="Per month, in the reporting currency." title="Revenue and costs">
              {o.report.months.length ? (
                <>
                  <BarChart
                    aria-label="Revenue, refunds, expenses and payroll per month"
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
                        name={s.label}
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
                        {s.label}
                      </li>
                    ))}
                  </ul>
                  <PnlTable
                    caption="Per month"
                    first="Month"
                    m={m}
                    rows={o.report.months.map((x) => ({
                      key: x.month,
                      label: monthLabel(x.month),
                      f: x,
                    }))}
                  />
                </>
              ) : (
                <p className="text-muted">No postings in this period.</p>
              )}
            </Panel>

            <div className="grid gap-6 lg:grid-cols-3">
              <Panel
                className="lg:col-span-2"
                description="Unattributed = postings whose branch can't be resolved."
                title="By branch"
              >
                <PnlTable
                  caption="Per branch"
                  first="Branch"
                  m={m}
                  rows={o.report.branches.map((b) => ({
                    key: b.branchId ?? "none",
                    label: b.branchId ? (o.branchNames[b.branchId] ?? b.branchId) : "Unattributed",
                    f: b,
                  }))}
                  visible
                />
              </Panel>
              <Panel title="Expenses by category">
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
                  <p className="text-muted">No expenses in this period.</p>
                )}
                <dl className="type-small mt-4 space-y-1 border-t border-separator pt-3">
                  <div className="flex justify-between">
                    <dt className="text-muted">Owed to vendors & staff</dt>
                    <dd className="type-data">{m(o.payables.amountMinor)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted">Wages payable</dt>
                    <dd className="type-data">{m(o.wagesPayable.amountMinor)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted">Input VAT to reclaim</dt>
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
  const table = (
    <div className="overflow-x-auto">
      <table className="type-data mt-2 w-full min-w-[520px] text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="text-xs text-muted">
            {[first, "Revenue", "Refunds", "Expenses", "Payroll", "Net"].map((h, i) => (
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
      <summary className="type-small cursor-pointer text-muted select-none">Show as table</summary>
      {table}
    </details>
  );
}
