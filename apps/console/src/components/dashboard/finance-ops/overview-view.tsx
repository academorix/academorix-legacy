import { isApiError, type FinanceOverview, type FinanceSetup } from "@academorix/api";
import type { PnlFigures } from "@academorix/domain";
import {
  useCreditForecast,
  useAdminInvoices,
  useExportLedgerJournal,
  useFinanceOverview,
  useFinanceSetup,
  useSaveBudget,
} from "@academorix/api/react";
import { currencyExponent, expenseAccount, formatMoney } from "@academorix/domain";
import { CircleCheck, CircleExclamation, Clock } from "@gravity-ui/icons";
import { BarChart } from "@heroui-pro/react/bar-chart";
import { Button } from "@heroui/react";
import { useState } from "react";
import { useNavigate } from "react-router";

import { SummaryTable } from "@/components/platform";
import { InlineDisclosure } from "@/components/platform/disclosure-section";
import { StatusChip } from "@/components/platform/status";
import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";
import { useAcademyDefaults } from "@/lib/use-academy-defaults";

import { KpiStrip, MetricKpi } from "../analytics";
import { ModuleChip } from "../crud";
import { PageShell, ViewSwitcher } from "../layout";
import { ErrorNote, Panel, KpiSkeleton } from "../ui";
import { Bound, NoAccess, Pill, useCommerceToasts } from "../commerce/kit";
import { academyToday } from "../datetime";
import { exportQueuedMessage } from "../notifications/running-jobs";
import { recentMonths, useFinanceCan, useMonthLabel } from "./kit";
import { useAllOfLevel } from "@academorix/tenancy";
import { invoiceAttention } from "./finance-model";
import { FinanceAlertsPanel, useTaxExport } from "./money-alerts";
import { Mark } from "@/components/platform/mark";
import { ListCutNote } from "@/components/platform/list-cut";

/*
 * /finance/overview — a P&L-style view per branch and period, read straight off the
 * double-entry ledger (revenue − refunds − expenses − payroll). Revenue is recognised
 * when an invoice is issued; expenses when approved; payroll when a run is approved.
 * Nothing here is stored — every figure is a sum of ledger entries. Budgets (row 2.60) are the
 * one input: a branch × category × month amount compared with the ledger's actuals. The
 * ledger journal CSV for the period is queued from the header (row 20.14) and offered for
 * download in the notification centre when it is ready.
 */

type Preset = "month" | "last" | "quarter" | "ytd";
// Calendar arithmetic on UTC-midnight instants stays in UTC, where it is exact; only the
// current month follows the academy's zone (a zone west of UTC would shift these by a day).
const iso = (d: Date) => d.toISOString().slice(0, 10);
function range(p: Preset, now = new Date()): { from: string; to: string } {
  const [y = 1970, m1 = 1] = academyToday(now).split("-").map(Number);
  const mo = m1 - 1;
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
  const allOf = useAllOfLevel();
  const monthLabel = useMonthLabel();
  const allowed = useFinanceCan("finance.manage");
  const setup = useFinanceSetup();
  const academy = useAcademyDefaults();
  const [preset, setPreset] = useState<Preset>("quarter");
  const [branch, setBranch] = useState<string | null>(null);
  const period = range(preset);
  const q = useFinanceOverview({ ...period, branchId: branch }, allowed.can);
  const ledger = useExportLedgerJournal();
  const taxExport = useTaxExport();
  const { toastError } = useCommerceToasts();
  const exportLedger = async () => {
    try {
      // Row 20.14: a background job — the bell's "Running" group follows it and the finished
      // job offers the file there.
      await ledger.mutateAsync(period);
      notify.info(t("console.finance.overview.ledgerExport.queued"), {
        description: exportQueuedMessage(t),
      });
    } catch (e) {
      toastError(e, t("console.finance.overview.ledgerExport.failed"));
    }
  };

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
      actions={
        <div className="flex items-center gap-2">
          <Button
            aria-label={t("console.finance.overview.ledgerExport.aria")}
            isPending={ledger.isPending}
            size="sm"
            variant="secondary"
            onPress={() => void exportLedger()}
          >
            {t("console.finance.overview.ledgerExport.button")}
          </Button>
          <Button
            aria-label={t("console.money.taxExport.aria")}
            isPending={taxExport.isPending}
            size="sm"
            variant="secondary"
            onPress={() => void taxExport(period)}
          >
            {t("console.money.taxExport.button")}
          </Button>
          <ModuleChip module="M11" status="live" />
        </div>
      }
      description={t("console.finance.overview.description")}
      filters={
        <div className="w-64">
          <Bound
            field={{
              name: "branch",
              label: t("console.finance.overview.branch"),
              kind: "select",
              options: [
                { id: "", label: allOf("branch", t("console.finance.overview.allBranches")) },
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
            <StatusChip
              icon={o.ledgerBalanced ? CircleCheck : CircleExclamation}
              label={`${
                o.ledgerBalanced
                  ? t("console.finance.overview.ledgerBalanced")
                  : t("console.finance.overview.ledgerUnbalanced")
              } · ${t("console.finance.overview.transactions", { count: o.transactions })}`}
              tone={o.ledgerBalanced ? "success" : "danger"}
            />
          ) : null}
        </div>

        <ReceivablesPanel />

        <FinanceAlertsPanel />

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
                        <Mark className="inline-block size-2.5" style={{ background: s.color }} />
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
                        className="flex items-center justify-between gap-3 type-small"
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
            <CreditForecastPanel />
            <BudgetPanel branch={branch} m={m} overview={o} setup={setup.data} />
          </>
        )}
      </div>
    </PageShell>
  );
}

/**
 * R1-62, what needs attention on the money side: invoices past due, invoices falling due this week
 * and part-paid ones, each with the amount still owed, summed from the invoice list the server
 * returns (nothing here is a stored figure). Each line opens the invoice list filtered the same way.
 */
function ReceivablesPanel() {
  const t = useT();
  const navigate = useNavigate();
  const q = useAdminInvoices();
  // The academy's day, not UTC's (FS-4).
  const [today] = useState(() => academyToday());
  if (isApiError(q.error, "permission_denied")) return null;
  const a = q.data ? invoiceAttention(q.data, today) : null;
  // N2: an empty list has no currency; only lines with a count are drawn, and an amount is
  // formatted only when the currency is known (formatMoney throws on an empty one).
  // Invoices of different currencies are never added together: with more than one currency in the
  // list the lines show counts only.
  const mixed = new Set((q.data ?? []).map((r) => r.amountDue.currency)).size > 1;
  const m = (n: number) =>
    a?.currency && !mixed ? formatMoney({ amountMinor: n, currency: a.currency }) : null;
  const lines = a
    ? [
        {
          id: "overdue",
          count: a.overdueCount,
          label: t("console.finance.r162.receivables.overdue", { count: a.overdueCount }),
          minor: a.overdueMinor as number | null,
          tone: "danger" as const,
        },
        {
          id: "soon",
          count: a.dueSoonCount,
          label: t("console.finance.r162.receivables.dueSoon", { count: a.dueSoonCount }),
          minor: a.dueSoonMinor as number | null,
          tone: "warning" as const,
        },
        {
          id: "partPaid",
          count: a.partPaidCount,
          label: t("console.finance.r162.receivables.partPaid", { count: a.partPaidCount }),
          minor: null,
          tone: "default" as const,
        },
      ]
        .filter((l) => l.count > 0)
        .map((l) => ({ ...l, amount: l.minor === null ? null : m(l.minor) }))
    : [];
  return (
    <Panel
      action={
        <Button size="sm" variant="secondary" onPress={() => void navigate("/finance/invoices")}>
          {t("console.finance.r162.receivables.open")}
        </Button>
      }
      description={t("console.finance.r162.receivables.description")}
      title={t("console.finance.r162.receivables.title")}
    >
      {q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : !a ? (
        <KpiSkeleton label={t("console.finance.r162.receivables.loading")} rows={2} />
      ) : lines.length === 0 ? (
        <div className="space-y-1">
          <p className="type-small text-muted">{t("console.finance.r162.receivables.clear")}</p>
          <ListCutNote cut={a.cut} />
        </div>
      ) : (
        <>
          <ul className="divide-y divide-separator">
            {lines.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-3 py-2 type-small">
                <span className="flex items-center gap-2">
                  <Pill
                    icon={l.tone === "default" ? Clock : CircleExclamation}
                    label={String(l.count)}
                    tone={l.tone}
                  />
                  {l.label}
                </span>
                {l.amount ? <span className="type-data">{l.amount}</span> : null}
              </li>
            ))}
          </ul>
          <ListCutNote cut={a.cut} />
        </>
      )}
    </Panel>
  );
}

/**
 * Spec 058 E.43: session credits on hand, the weekly burn and what is expected to expire unused.
 * Only for entitlements.view holders (the server answers the rest with permission_denied).
 */
function CreditForecastPanel() {
  const t = useT();
  const q = useCreditForecast();
  if (isApiError(q.error, "permission_denied")) return null;
  const f = q.data;
  return (
    <Panel
      description={t("console.finance.overview.credits.description")}
      title={t("console.finance.overview.credits.title")}
    >
      {q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : !f ? (
        <KpiSkeleton label={t("console.finance.overview.credits.loading")} rows={4} />
      ) : (
        <KpiStrip label={t("console.finance.overview.credits.title")}>
          <MetricKpi label={t("console.finance.overview.credits.available")} value={f.available} />
          <MetricKpi
            detail={t("console.finance.overview.credits.basedOn", { count: f.basedOn })}
            label={t("console.finance.overview.credits.weeklyBurn")}
            spark={f.weeklyConsumed}
            value={f.weeklyBurn}
          />
          <MetricKpi
            display={
              f.weeksOfCover === null
                ? t("console.finance.overview.credits.noUse")
                : t("console.finance.overview.credits.weeks", {
                    count: Math.floor(f.weeksOfCover),
                  })
            }
            label={t("console.finance.overview.credits.cover")}
            tone={f.weeksOfCover !== null && f.weeksOfCover < 2 ? "warning" : undefined}
            value={f.weeksOfCover ?? 0}
          />
          <MetricKpi
            label={t("console.finance.overview.credits.expiring")}
            tone={f.expectedExpiredUnits > 0 ? "warning" : undefined}
            value={f.expectedExpiredUnits}
          />
        </KpiStrip>
      )}
    </Panel>
  );
}

/** Budget vs actual for the period, most over budget first, plus the cell editor. */
function BudgetPanel({
  overview,
  setup,
  branch,
  m,
}: {
  overview: FinanceOverview;
  setup: FinanceSetup | undefined;
  branch: string | null;
  m: (n: number) => string;
}) {
  const t = useT();
  const canEdit = useFinanceCan("expenses.manage");
  const names = new Map<string, string>(
    (setup?.categories ?? []).map((c) => [expenseAccount(c.code), c.name]),
  );
  const lines = overview.budgets ?? [];
  return (
    <Panel
      description={t("console.finance.overview.budgets.description")}
      title={t("console.finance.overview.budgets.title")}
    >
      {lines.length ? (
        <SummaryTable
          caption={t("console.finance.overview.budgets.caption")}
          columns={[
            {
              id: "category",
              header: t("console.finance.overview.budgets.category"),
              cell: (r) => names.get(r.account) ?? humanCategory(r.account),
            },
            {
              id: "budget",
              header: t("console.finance.overview.budgets.budget"),
              align: "end",
              cell: (r) => m(r.budgetMinor),
            },
            {
              id: "actual",
              header: t("console.finance.overview.budgets.actual"),
              align: "end",
              cell: (r) => m(r.actualMinor),
            },
            {
              id: "variance",
              header: t("console.finance.overview.budgets.variance"),
              align: "end",
              cell: (r) => m(r.varianceMinor),
            },
            {
              id: "status",
              header: t("console.finance.overview.budgets.status"),
              cell: (r) =>
                r.over ? (
                  <Pill
                    icon={CircleExclamation}
                    label={t("console.finance.overview.budgets.over")}
                    tone="danger"
                  />
                ) : (
                  <Pill
                    icon={CircleCheck}
                    label={t("console.finance.overview.budgets.within")}
                    tone="success"
                  />
                ),
            },
          ]}
          getRowId={(r) => r.account}
          rows={lines}
        />
      ) : (
        <p className="text-muted">{t("console.finance.overview.budgets.none")}</p>
      )}
      {canEdit.can && setup ? (
        <BudgetForm key={branch ?? "all"} branch={branch} setup={setup} />
      ) : null}
    </Panel>
  );
}

interface BudgetValues {
  branchScopeId: string | null;
  categoryId: string | null;
  period: string | null;
  amountMinor: number | null;
}

function BudgetForm({ setup, branch }: { setup: FinanceSetup; branch: string | null }) {
  const t = useT();
  const monthLabel = useMonthLabel();
  const { toastError } = useCommerceToasts();
  const save = useSaveBudget();
  // The academy's month, not UTC's (ACA-1213).
  const thisMonth = academyToday().slice(0, 7);
  const [year, month] = thisMonth.split("-").map(Number);
  // Two months ahead back to nine ago — budgets are mostly set for the months to come.
  const months = recentMonths(12, new Date(Date.UTC(year!, month! - 1 + 2, 1)));
  const [v, setV] = useState<BudgetValues>({
    branchScopeId: branch ?? setup.branches[0]?.id ?? null,
    categoryId: null,
    period: thisMonth,
    amountMinor: null,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const submit = async () => {
    const e: Record<string, string> = {};
    if (!v.branchScopeId) e.branchScopeId = t("console.finance.overview.budgets.form.pickBranch");
    if (!v.categoryId) e.categoryId = t("console.finance.overview.budgets.form.pickCategory");
    if (!v.period) e.period = t("console.finance.overview.budgets.form.pickMonth");
    if (v.amountMinor == null || v.amountMinor < 0)
      e.amountMinor = t("console.finance.overview.budgets.form.amountRequired");
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      await save.mutateAsync({
        branchScopeId: v.branchScopeId!,
        categoryId: v.categoryId!,
        period: v.period!,
        amountMinor: v.amountMinor!,
      });
      notify.success(
        v.amountMinor === 0
          ? t("console.finance.overview.budgets.form.cleared")
          : t("console.finance.overview.budgets.form.saved"),
      );
      setV({ ...v, amountMinor: null });
    } catch (err) {
      toastError(err);
    }
  };
  return (
    <form
      aria-label={t("console.finance.overview.budgets.form.title")}
      className="mt-4 grid gap-3 border-t border-separator pt-4 sm:grid-cols-2 lg:grid-cols-5"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Bound
        error={errors.branchScopeId}
        field={{
          name: "branchScopeId",
          label: t("console.finance.overview.branch"),
          kind: "select",
          required: true,
          options: setup.branches.map((b) => ({ id: b.id, label: b.name })),
        }}
        value={v.branchScopeId}
        onChange={(x) => setV({ ...v, branchScopeId: (x as string | null) ?? null })}
      />
      <Bound
        error={errors.categoryId}
        field={{
          name: "categoryId",
          label: t("console.finance.overview.budgets.category"),
          kind: "select",
          required: true,
          options: setup.categories
            .filter((c) => !c.archived)
            .map((c) => ({ id: c.id, label: c.name })),
        }}
        value={v.categoryId}
        onChange={(x) => setV({ ...v, categoryId: (x as string | null) ?? null })}
      />
      <Bound
        error={errors.period}
        field={{
          name: "period",
          label: t("console.finance.overview.budgets.form.month"),
          kind: "select",
          required: true,
          options: months.map((mo) => ({ id: mo, label: monthLabel(mo) })),
        }}
        value={v.period}
        onChange={(x) => setV({ ...v, period: (x as string | null) ?? null })}
      />
      <Bound
        error={errors.amountMinor}
        field={{
          name: "amountMinor",
          label: t("console.finance.overview.budgets.form.amount"),
          kind: "money",
          currency: setup.currency,
          required: true,
        }}
        value={v.amountMinor}
        onChange={(x) => setV({ ...v, amountMinor: (x as number | null) ?? null })}
      />
      <div className="flex items-end">
        <Button isPending={save.isPending} type="submit" variant="secondary">
          {t("console.finance.overview.budgets.form.submit")}
        </Button>
      </div>
    </form>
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
    <SummaryTable
      caption={caption}
      className="mt-2"
      columns={[
        { id: "label", header: first, cell: (r) => r.label },
        {
          id: "revenue",
          header: t("console.finance.overview.revenue"),
          align: "end",
          cell: (r) => m(r.f.revenueMinor),
        },
        {
          id: "refunds",
          header: t("console.finance.overview.refunds"),
          align: "end",
          cell: (r) => m(r.f.refundsMinor),
        },
        {
          id: "expenses",
          header: t("console.finance.overview.expenses"),
          align: "end",
          cell: (r) => m(r.f.expensesMinor),
        },
        {
          id: "payroll",
          header: t("console.finance.overview.payroll"),
          align: "end",
          cell: (r) => m(r.f.payrollMinor),
        },
        {
          id: "net",
          header: t("console.finance.overview.net"),
          align: "end",
          cell: (r) => (
            <span className={r.f.netMinor < 0 ? "font-semibold text-danger" : "font-semibold"}>
              {m(r.f.netMinor)}
            </span>
          ),
        },
      ]}
      getRowId={(r) => r.key}
      rows={rows}
    />
  );
  if (visible) return table;
  return (
    <InlineDisclosure className="mt-2 type-small" label={t("console.finance.overview.showTable")}>
      {table}
    </InlineDisclosure>
  );
}
