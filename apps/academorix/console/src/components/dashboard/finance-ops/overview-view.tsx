import {
  isApiError,
  type AdminInvoiceRow,
  type FinanceOverview,
  type FinanceSetup,
} from "@academorix/api";
import type { PnlFigures, SportKey } from "@academorix/domain";
import {
  useAdminInvoices,
  useAdminTeams,
  useAssistantAvailability,
  useCreditForecast,
  useExportLedgerJournal,
  useFinanceOverview,
  useFinanceSetup,
  usePayRuns,
  useSaveBudget,
} from "@academorix/api/react";
import { expenseAccount, formatMoney, sport } from "@academorix/domain";
import {
  ArrowDownToLine,
  ArrowRight,
  ChartColumn,
  CircleCheck,
  CircleExclamation,
  Clock,
  MapPin,
  Person,
  Receipt,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { BarChart } from "@heroui-pro/react/bar-chart";
import { Button } from "@heroui/react";
import { useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { useOptionalAssistant } from "@/components/dashboard/assistant/assistant-context";
import { SummaryTable } from "@/components/platform";
import { AiAction } from "@/components/platform/ai-action";
import { AiMark } from "@/components/platform/ai-mark";
import { InlineDisclosure } from "@/components/platform/disclosure-section";
import { FillMeter } from "@/components/platform/fill-meter";
import { INVOICE_LIST_CAP, ListCutNote, listCut } from "@/components/platform/list-cut";
import { Mark } from "@/components/platform/mark";
import { StatusChip } from "@/components/platform/status";
import { notify } from "@/components/platform/notify";
import { useI18n, useT } from "@/components/i18n/i18n";
import { useAcademyDefaults } from "@/hooks/use-academy-defaults";
import { useAllOfLevel } from "@academorix/tenancy";

import { KpiStrip, MetricKpi } from "../analytics";
import { ModuleChip } from "../crud";
import { ResourceDrawer, RouteDrawer, useRouteOverlay } from "../drawer";
import { PageShell, ViewSegment } from "../layout";
import { SelectField } from "../pickers/select-field";
import { programmeColor, programmeOf } from "../programme";
import { ErrorNote, Panel, KpiSkeleton, RowsSkeleton } from "../ui";
import { Bound, NoAccess, Pill, useCommerceToasts } from "../commerce/kit";
import { academyToday } from "../datetime";
import { formatDate } from "../format";
import { exportQueuedMessage } from "../notifications/running-jobs";
import { PayRunStatusPill, recentMonths, useFinanceCan, useMonthLabel } from "./kit";
import { FinanceAlertsPanel } from "./money-alerts";
import {
  billedByMonth,
  moneyBriefLines,
  overdueByAge,
  owedNow,
  periodBilling,
  revenueByProgramme,
  shares,
  sportByTeamName,
  type AgeBucketId,
  type MoneyBriefInput,
  type ShareLine,
} from "./overview-model";

/*
 * /finance/overview, drawn as the FinanceOverview board (ACA-2646). The head carries the ledger's
 * balance beside the title, the period, the branch and Export ledger; then the money brief (the
 * Assistant's sentence from the figures, "AI leads, it does not wait": one press opens it with the
 * ask, nothing is sent from here), the KPI row (billed, collected, overdue, revenue, profit), session
 * credits, billed against collected per month, overdue by age, revenue by programme and by branch,
 * payroll and expenses this month, how the profit adds up, and budget vs actual (set in a drawer,
 * never inline on a read page). The P&L figures come straight off the double-entry ledger (revenue
 * − refunds − expenses − payroll); billed, collected and overdue are sums of the invoice list the
 * server returns. Money on a tile is in whole units (ui.md 5g.7), in tables and lines with cents.
 */

type Preset = "month" | "last" | "quarter" | "ytd";
const PRESETS: readonly Preset[] = ["month", "last", "quarter", "ytd"];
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

const AGE_KEY = {
  week: "console.finance.overview.age.week",
  month: "console.finance.overview.age.month",
  twoMonths: "console.finance.overview.age.twoMonths",
  older: "console.finance.overview.age.older",
} as const satisfies Record<AgeBucketId, string>;
const AGE_TONE = {
  week: "accent",
  month: "warning",
  twoMonths: "warning",
  older: "danger",
} as const;

export function FinanceOverviewView() {
  const { t, format } = useI18n();
  const allOf = useAllOfLevel();
  const allowed = useFinanceCan("finance.manage");
  const setup = useFinanceSetup();
  const academy = useAcademyDefaults();
  const [preset, setPreset] = useState<Preset>("month");
  const [branch, setBranch] = useState<string | null>(null);
  const period = range(preset);
  const q = useFinanceOverview({ ...period, branchId: branch }, allowed.can);
  const invoices = useAdminInvoices();
  const ledger = useExportLedgerJournal();
  const { toastError } = useCommerceToasts();
  // The academy's day, not UTC's (FS-4).
  const [today] = useState(() => academyToday());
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
  const total = o?.report.total;
  const branchName = branch
    ? (setup.data?.branches.find((b) => b.id === branch)?.name ?? branch)
    : allOf("branch", t("console.finance.overview.allBranches")).toLowerCase();
  const shownTo = period.to > today ? today : period.to;
  const rows = invoices.data ?? [];
  const money = invoices.data
    ? {
        billing: periodBilling(rows, { ...period, currency: cur }),
        owed: owedNow(rows, today, cur),
        cut: listCut(rows.length, INVOICE_LIST_CAP),
      }
    : null;
  const invoicesState = invoices.isError ? ("failed" as const) : undefined;

  return (
    <PageShell
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <ViewSegment
            ariaLabel={t("console.finance.overview.period")}
            options={PRESETS.map((p) => ({
              id: p,
              label: t(`console.finance.overview.preset.${p}`),
            }))}
            value={preset}
            onChange={setPreset}
          />
          <SelectField
            hideLabel
            className="w-56"
            label={t("console.finance.overview.branch")}
            options={[
              { id: "", label: allOf("branch", t("console.finance.overview.allBranches")) },
              ...(setup.data?.branches ?? []).map((b) => ({ id: b.id, label: b.name })),
            ]}
            startAdornment={
              <span className="type-small text-muted">
                {t("console.finance.overview.branchPrefix")}
              </span>
            }
            value={branch ?? ""}
            variant="secondary"
            onChange={(v) => setBranch(v || null)}
          />
          <Button
            aria-label={t("console.finance.overview.ledgerExport.aria")}
            isPending={ledger.isPending}
            size="sm"
            variant="secondary"
            onPress={() => void exportLedger()}
          >
            <ArrowDownToLine aria-hidden className="size-4" />
            {t("console.finance.overview.ledgerExport.button")}
          </Button>
          <ModuleChip module="M11" status="live" />
        </div>
      }
      description={t("console.finance.overview.scope", {
        from: formatDate(period.from),
        to: formatDate(shownTo),
        branch: branchName,
        currency: cur,
      })}
      title={t("console.finance.overview.title")}
      titleMeta={
        o ? (
          <StatusChip
            icon={o.ledgerBalanced ? CircleCheck : CircleExclamation}
            label={
              o.ledgerBalanced
                ? t("console.finance.overview.ledgerBalanced")
                : t("console.finance.overview.ledgerUnbalanced")
            }
            tone={o.ledgerBalanced ? "success" : "danger"}
          />
        ) : null
      }
      variant="list"
    >
      <div className="space-y-6">
        {q.isError ? (
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        ) : !o || !total ? (
          <KpiSkeleton label={t("console.finance.overview.loading")} rows={8} />
        ) : (
          <>
            <MoneyBrief
              error={invoices.isError ? invoices.error : null}
              input={
                money
                  ? {
                      collectedShare:
                        money.billing.share === null
                          ? null
                          : format.percent(money.billing.share, { maximumFractionDigits: 0 }),
                      notDue: m(money.owed.notDueMinor),
                      overdue: {
                        count: money.owed.overdueCount,
                        amount: m(money.owed.overdueMinor),
                      },
                      profit: { negative: total.netMinor < 0, amount: m(Math.abs(total.netMinor)) },
                    }
                  : null
              }
              onRetry={() => void invoices.refetch()}
            />

            <div className="space-y-2">
              <KpiStrip label={t("console.finance.overview.kpiLabel")}>
                <MetricKpi
                  currency={cur}
                  detail={
                    money
                      ? t("console.finance.overview.kpi.billedDetail", {
                          count: money.billing.count,
                        })
                      : undefined
                  }
                  kind="money"
                  label={t("console.finance.overview.kpi.billed")}
                  state={invoicesState}
                  value={money?.billing.billedMinor}
                  onRetry={() => void invoices.refetch()}
                />
                <MetricKpi
                  currency={cur}
                  detail={
                    money && money.billing.share !== null
                      ? t("console.finance.overview.kpi.collectedDetail", {
                          share: format.percent(money.billing.share, { maximumFractionDigits: 0 }),
                        })
                      : undefined
                  }
                  kind="money"
                  label={t("console.finance.overview.kpi.collected")}
                  state={invoicesState}
                  value={money?.billing.collectedMinor}
                  onRetry={() => void invoices.refetch()}
                />
                <MetricKpi
                  currency={cur}
                  detail={
                    money
                      ? money.owed.overdueCount
                        ? t("console.finance.overview.kpi.overdueDetail", {
                            count: money.owed.overdueCount,
                          })
                        : t("console.finance.invoices.kpi.nothingOverdue")
                      : undefined
                  }
                  href="/finance/invoices?status=overdue"
                  kind="money"
                  label={t("console.finance.overview.kpi.overdue")}
                  state={invoicesState}
                  tone={money?.owed.overdueCount ? "warning" : undefined}
                  value={money?.owed.overdueMinor}
                  onRetry={() => void invoices.refetch()}
                />
                <MetricKpi
                  currency={cur}
                  detail={t("console.finance.overview.revenueDetail")}
                  kind="money"
                  label={t("console.finance.overview.revenue")}
                  value={total.revenueMinor}
                />
                <MetricKpi
                  currency={cur}
                  detail={t("console.finance.overview.kpi.profitDetail")}
                  kind="money"
                  label={
                    total.netMinor < 0
                      ? t("console.finance.overview.loss")
                      : t("console.finance.overview.profit")
                  }
                  tone={total.netMinor < 0 ? "danger" : undefined}
                  value={total.netMinor}
                />
              </KpiStrip>
              {/* Billed, collected and overdue add up the server's newest page of invoices (N1). */}
              <ListCutNote cut={money?.cut ?? null} />
            </div>

            <CreditForecastPanel />

            <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <CollectedPanel currency={cur} m={m} rows={invoices.data} />
              <OverduePanel m={m} rows={invoices.data} today={today} currency={cur} />
            </div>

            <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <ProgrammePanel
                currency={cur}
                m={m}
                period={period}
                revenueMinor={total.revenueMinor}
                rows={invoices.data}
              />
              <BranchPanel m={m} overview={o} />
            </div>

            <div className="grid gap-6 md:grid-cols-2">
              <PayrollPanel m={m} />
              <ExpensesPanel m={m} overview={o} />
            </div>

            <ProfitStrip m={m} overview={o} />

            <BudgetPanel branch={branch} m={m} overview={o} setup={setup.data} />

            <FinanceAlertsPanel />
          </>
        )}
      </div>
    </PageShell>
  );
}

/**
 * The money brief (FinanceOverview): one sentence of figures from this page, "Go through money with
 * me" (opens the Assistant with the ask, only while the server says AI is on) and how it was worked
 * out. Figures only: no family or child is named, and nothing is sent from here.
 */
function MoneyBrief({
  input,
  error,
  onRetry,
}: {
  input: MoneyBriefInput | null;
  error: unknown;
  onRetry: () => void;
}) {
  const t = useT();
  const assistant = useOptionalAssistant();
  const availability = useAssistantAvailability(!!assistant);
  const aiOn = !!assistant && availability.data?.available === true;
  const title = t("console.finance.overview.brief.title");
  return (
    <Panel
      action={<AiMark size={16} />}
      description={t("console.finance.overview.brief.source")}
      title={title}
    >
      <div className="space-y-3" data-testid="money-brief">
        {error ? (
          <ErrorNote error={error} onRetry={onRetry} />
        ) : input ? (
          <p className="type-body m-0 max-w-[90ch]">
            {moneyBriefLines(input)
              .map((line) => t(line.key, line.values))
              .join(" ")}
          </p>
        ) : (
          <KpiSkeleton label={t("console.state.loading")} rows={1} />
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {aiOn && input ? (
            <AiAction
              action={t("console.finance.overview.brief.action")}
              size="sm"
              onPress={() =>
                assistant?.open({ prompt: t("console.finance.overview.brief.prompt"), send: true })
              }
            />
          ) : null}
          <InlineDisclosure className="type-small" label={t("console.finance.overview.brief.how")}>
            <ul className="type-small m-0 mt-2 list-disc space-y-1 ps-5 text-muted">
              <li>{t("console.finance.overview.brief.howBilled")}</li>
              <li>{t("console.finance.overview.brief.howOwed")}</li>
              <li>{t("console.finance.overview.brief.howProfit")}</li>
            </ul>
          </InlineDisclosure>
          <p className="type-small m-0 ms-auto text-muted">
            {t("console.finance.overview.brief.privacy")}
          </p>
        </div>
      </div>
    </Panel>
  );
}

/** A panel's icon tile, as the board draws it beside every widget title. */
function PanelIcon({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden
      className="grid size-8 shrink-0 place-items-center rounded-control border border-separator text-muted"
    >
      {children}
    </span>
  );
}

/** Billed against collected for the last six issue months (paired bars), with its table. */
function CollectedPanel({
  rows,
  currency,
  m,
}: {
  rows: readonly AdminInvoiceRow[] | undefined;
  currency: string;
  m: (n: number) => string;
}) {
  const t = useT();
  const monthLabel = useMonthLabel();
  const months = [...recentMonths(6)].reverse();
  const data = rows ? billedByMonth(rows, months, currency) : null;
  const last = data?.at(-1);
  const series = [
    { key: "billed", label: t("console.finance.overview.kpi.billed"), color: "var(--chart-2)" },
    {
      key: "collected",
      label: t("console.finance.overview.kpi.collected"),
      color: "var(--chart-1)",
    },
  ] as const;
  return (
    <Panel
      action={
        <PanelIcon>
          <ChartColumn className="size-4" />
        </PanelIcon>
      }
      description={t("console.finance.overview.collectedChart.description")}
      title={t("console.finance.overview.collectedChart.title")}
    >
      {!data ? (
        <KpiSkeleton label={t("console.finance.overview.loading")} rows={4} />
      ) : (
        <>
          <BarChart
            aria-label={t("console.finance.overview.collectedChart.title")}
            data={data.map((x) => ({
              month: monthLabel(x.month),
              billed: x.billedMinor,
              collected: x.collectedMinor,
            }))}
            height={220}
          >
            <BarChart.Grid vertical={false} />
            <BarChart.XAxis dataKey="month" />
            <BarChart.YAxis tickFormatter={(v: number) => m(Math.round(v))} width={96} />
            {series.map((s) => (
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
                  valueFormatter={(v: number | string) => m(Math.round(Number(v)))}
                />
              }
            />
          </BarChart>
          <ul aria-hidden className="type-small mt-2 flex flex-wrap gap-4 text-muted">
            {series.map((s) => (
              <li key={s.key} className="inline-flex items-center gap-1.5">
                <Mark className="inline-block size-2.5" style={{ background: s.color }} />
                {s.label}
              </li>
            ))}
          </ul>
          {last ? (
            <p className="type-small mt-2 mb-0">
              {t("console.finance.overview.collectedChart.summary", {
                month: monthLabel(last.month),
                billed: m(last.billedMinor),
                collected: m(last.collectedMinor),
              })}
            </p>
          ) : null}
          <InlineDisclosure
            className="mt-2 type-small"
            label={t("console.finance.overview.showTable")}
          >
            <SummaryTable
              caption={t("console.finance.overview.collectedChart.title")}
              className="mt-2"
              columns={[
                {
                  id: "month",
                  header: t("console.finance.overview.month"),
                  cell: (r) => monthLabel(r.month),
                },
                {
                  id: "billed",
                  header: t("console.finance.overview.kpi.billed"),
                  align: "end",
                  cell: (r) => m(r.billedMinor),
                },
                {
                  id: "collected",
                  header: t("console.finance.overview.kpi.collected"),
                  align: "end",
                  cell: (r) => m(r.collectedMinor),
                },
              ]}
              getRowId={(r) => r.month}
              rows={data}
            />
          </InlineDisclosure>
        </>
      )}
    </Panel>
  );
}

/** Overdue money by age: four buckets with a bar each, and the overdue invoices behind them. */
function OverduePanel({
  rows,
  today,
  currency,
  m,
}: {
  rows: readonly AdminInvoiceRow[] | undefined;
  today: string;
  currency: string;
  m: (n: number) => string;
}) {
  const t = useT();
  const age = rows ? overdueByAge(rows, today, currency) : null;
  return (
    <Panel
      action={
        <PanelIcon>
          <Clock className="size-4" />
        </PanelIcon>
      }
      description={
        age
          ? t("console.finance.overview.age.description", {
              count: age.count,
              amount: m(age.minor),
            })
          : undefined
      }
      title={t("console.finance.overview.age.title")}
    >
      {!age ? (
        <KpiSkeleton label={t("console.finance.overview.loading")} rows={4} />
      ) : age.count === 0 ? (
        <p className="type-small m-0 text-muted">
          {t("console.finance.invoices.kpi.nothingOverdue")}
        </p>
      ) : (
        <div className="space-y-3">
          <ul className="m-0 list-none space-y-3 p-0">
            {age.buckets.map((b) => (
              <li key={b.id} className="space-y-1.5">
                <span className="type-small flex items-baseline justify-between gap-3">
                  <span>
                    {t(AGE_KEY[b.id])}{" "}
                    <span className="text-muted">
                      · {t("console.finance.overview.age.count", { count: b.count })}
                    </span>
                  </span>
                  <span className="type-data font-semibold">{m(b.minor)}</span>
                </span>
                <FillMeter
                  label={t(AGE_KEY[b.id])}
                  max={age.minor}
                  tone={AGE_TONE[b.id]}
                  value={b.minor}
                  valueText={m(b.minor)}
                />
              </li>
            ))}
          </ul>
          <Link
            className="type-small group inline-flex items-center gap-1 font-semibold"
            to="/finance/invoices?status=overdue"
          >
            {t("console.finance.overview.age.open", { count: age.count })}
            <ArrowRight
              aria-hidden
              className="size-3.5 transition-transform group-hover:translate-x-1 rtl:-scale-x-100 rtl:group-hover:-translate-x-1"
            />
          </Link>
        </div>
      )}
    </Panel>
  );
}

/** One bar list (revenue by programme or by branch): a dot, the name, the share and the amount. */
function ShareList<K>({
  lines,
  name,
  dot,
  m,
}: {
  lines: readonly ShareLine<K | null>[];
  name: (key: K | null) => string;
  dot?: (key: K) => string;
  m: (n: number) => string;
}) {
  const { format } = useI18n();
  return (
    <ul className="m-0 list-none space-y-3 p-0">
      {lines.map((l) => {
        const label = name(l.key);
        const pct = format.percent(l.share, { maximumFractionDigits: 1 });
        return (
          <li key={label} className="space-y-1.5">
            <span className="type-small flex items-baseline justify-between gap-3">
              <span className="inline-flex min-w-0 items-center gap-2">
                {dot && l.key !== null ? (
                  <Mark
                    className="inline-block size-2.5 shrink-0"
                    style={{ background: dot(l.key) }}
                  />
                ) : null}
                <span className="truncate">{label}</span>
                <span className="text-muted tabular-nums">· {pct}</span>
              </span>
              <span className="type-data font-semibold">{m(l.minor)}</span>
            </span>
            <FillMeter label={label} max={1} value={l.share} valueText={pct} />
          </li>
        );
      })}
    </ul>
  );
}

/** Revenue by programme for the period: invoices issued, net of VAT, under each team's sport. */
function ProgrammePanel({
  rows,
  period,
  currency,
  revenueMinor,
  m,
}: {
  rows: readonly AdminInvoiceRow[] | undefined;
  period: { from: string; to: string };
  currency: string;
  revenueMinor: number;
  m: (n: number) => string;
}) {
  const t = useT();
  const teams = useAdminTeams();
  const sportOf = sportByTeamName<SportKey>(
    (teams.data ?? []).map((r) => ({ name: r.team.name, sportKey: r.team.sportKey })),
  );
  const lines =
    rows && teams.data
      ? revenueByProgramme(rows, { ...period, currency }, (r) => sportOf(r.teamName))
      : null;
  return (
    <Panel
      action={
        <PanelIcon>
          <Receipt className="size-4" />
        </PanelIcon>
      }
      description={t("console.finance.overview.programme.description", { amount: m(revenueMinor) })}
      title={t("console.finance.overview.programme.title")}
    >
      {teams.isError ? (
        <ErrorNote error={teams.error} onRetry={() => void teams.refetch()} />
      ) : !lines ? (
        <KpiSkeleton label={t("console.finance.overview.loading")} rows={4} />
      ) : lines.length === 0 ? (
        <p className="type-small m-0 text-muted">{t("console.finance.overview.noPostings")}</p>
      ) : (
        <>
          <ShareList
            dot={(k: SportKey) => programmeColor(programmeOf(k))}
            lines={lines}
            m={m}
            name={(k) =>
              k === null ? t("console.finance.overview.programme.none") : sport(k).name
            }
          />
          <p className="type-small mt-3 mb-0 text-muted">
            {t("console.finance.overview.programme.note")}
          </p>
        </>
      )}
    </Panel>
  );
}

/** Revenue by branch, off the ledger: where it was earned, with the full P&L per branch as a table. */
function BranchPanel({ overview: o, m }: { overview: FinanceOverview; m: (n: number) => string }) {
  const t = useT();
  const lines = shares(o.report.branches.map((b) => ({ key: b.branchId, minor: b.revenueMinor })));
  return (
    <Panel
      action={
        <PanelIcon>
          <MapPin className="size-4" />
        </PanelIcon>
      }
      description={t("console.finance.overview.branchRevenue.description")}
      title={t("console.finance.overview.branchRevenue.title")}
    >
      {lines.length === 0 ? (
        <p className="type-small m-0 text-muted">{t("console.finance.overview.noPostings")}</p>
      ) : (
        <ShareList
          lines={lines}
          m={m}
          name={(k) =>
            k === null ? t("console.finance.overview.unattributed") : (o.branchNames[k] ?? k)
          }
        />
      )}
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
      />
    </Panel>
  );
}

/** Label and figure on one line (the board's small widget rows). */
function Line({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <div className="type-small flex items-baseline justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className="type-data m-0 font-semibold">{value}</dd>
    </div>
  );
}

/** An arrow link at a widget's foot. */
function FootLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link className="type-small group inline-flex items-center gap-1 font-semibold" to={to}>
      {children}
      <ArrowRight
        aria-hidden
        className="size-3.5 transition-transform group-hover:translate-x-1 rtl:-scale-x-100 rtl:group-hover:-translate-x-1"
      />
    </Link>
  );
}

/** This month's pay run (Payroll this month): its state, the cost and what reaches staff banks. */
function PayrollPanel({ m }: { m: (n: number) => string }) {
  const t = useT();
  const allowed = useFinanceCan("payroll.view");
  const runs = usePayRuns(allowed.can);
  const monthLabel = useMonthLabel();
  const month = academyToday().slice(0, 7);
  if (!allowed.can || isApiError(runs.error, "permission_denied")) return null;
  const run = (runs.data ?? []).find((r) => r.period.start.startsWith(month)) ?? null;
  return (
    <Panel
      action={
        run ? (
          <PayRunStatusPill status={run.status} />
        ) : (
          <PanelIcon>
            <Person className="size-4" />
          </PanelIcon>
        )
      }
      description={
        run
          ? t("console.finance.overview.payroll.run", { number: run.number, count: run.headcount })
          : monthLabel(month)
      }
      title={t("console.finance.overview.payroll.title")}
    >
      {runs.isError ? (
        <ErrorNote error={runs.error} onRetry={() => void runs.refetch()} />
      ) : !runs.data ? (
        <KpiSkeleton label={t("console.finance.overview.loading")} rows={2} />
      ) : run ? (
        <div className="space-y-3">
          <dl className="m-0 space-y-1.5">
            <Line
              label={t("console.finance.overview.payroll.gross")}
              value={m(run.gross.amountMinor)}
            />
            <Line
              label={t("console.finance.overview.payroll.net")}
              value={m(run.net.amountMinor)}
            />
          </dl>
          <FootLink to="/finance/payroll">{t("console.finance.overview.payroll.open")}</FootLink>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="type-small m-0 text-muted">{t("console.finance.overview.payroll.none")}</p>
          <FootLink to="/finance/payroll">{t("console.finance.overview.payroll.prepare")}</FootLink>
        </div>
      )}
    </Panel>
  );
}

/** Expenses for the period (Expenses this month): approved, waiting, owed and VAT to reclaim. */
function ExpensesPanel({
  overview: o,
  m,
}: {
  overview: FinanceOverview;
  m: (n: number) => string;
}) {
  const t = useT();
  return (
    <Panel
      action={
        <PanelIcon>
          <Receipt className="size-4" />
        </PanelIcon>
      }
      description={t("console.finance.overview.expensesCard.description")}
      title={t("console.finance.overview.expensesCard.title")}
    >
      <div className="space-y-3">
        <dl className="m-0 space-y-1.5">
          <Line
            label={t("console.finance.overview.expensesCard.approved")}
            value={m(o.report.total.expensesMinor)}
          />
          <Line
            label={t("console.finance.overview.expensesCard.waiting")}
            value={
              o.pendingApproval ? (
                <span className="inline-flex items-center gap-1.5">
                  <TriangleExclamation aria-hidden className="size-3.5 text-warning" />
                  {t("console.finance.overview.awaitingApproval", { count: o.pendingApproval })}
                </span>
              ) : (
                t("console.finance.overview.expensesCard.noneWaiting")
              )
            }
          />
          <Line label={t("console.finance.overview.payables")} value={m(o.payables.amountMinor)} />
          <Line label={t("console.finance.overview.vatInput")} value={m(o.vatInput.amountMinor)} />
        </dl>
        {o.report.expensesByCategory.length ? (
          <InlineDisclosure className="type-small" label={t("console.finance.overview.byCategory")}>
            <ul className="m-0 mt-2 list-none space-y-1.5 p-0">
              {o.report.expensesByCategory.map((c) => (
                <li key={c.account} className="type-small flex items-center justify-between gap-3">
                  <span>{humanCategory(c.account)}</span>
                  <span className="type-data">{m(c.amountMinor)}</span>
                </li>
              ))}
            </ul>
          </InlineDisclosure>
        ) : null}
        <FootLink to="/finance/expenses">
          {t("console.finance.overview.expensesCard.open")}
        </FootLink>
      </div>
    </Panel>
  );
}

/** "How the profit adds up": revenue minus refunds, expenses and payroll is the profit. */
function ProfitStrip({ overview: o, m }: { overview: FinanceOverview; m: (n: number) => string }) {
  const t = useT();
  const monthLabel = useMonthLabel();
  const f = o.report.total;
  const part = (label: string, minor: number) => (
    <span className="inline-flex items-baseline gap-1.5">
      <span className="text-muted">{label}</span>
      <span className="type-data font-semibold">{m(minor)}</span>
    </span>
  );
  const word = (w: string) => <span className="text-muted">{w}</span>;
  return (
    <section
      aria-label={t("console.finance.overview.equation.title")}
      className="space-y-3 rounded-control border border-separator bg-surface p-4"
    >
      <p className="type-small m-0 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="type-caption font-semibold tracking-wide text-muted uppercase">
          {t("console.finance.overview.equation.title")}
        </span>
        {part(t("console.finance.overview.revenue"), f.revenueMinor)}
        {word(t("console.finance.overview.equation.minus"))}
        {part(t("console.finance.overview.refunds"), f.refundsMinor)}
        {word(t("console.finance.overview.equation.minus"))}
        {part(t("console.finance.overview.expenses"), f.expensesMinor)}
        {word(t("console.finance.overview.equation.minus"))}
        {part(t("console.finance.overview.payroll"), f.payrollMinor)}
        {word(t("console.finance.overview.equation.is"))}
        {part(
          f.netMinor < 0
            ? t("console.finance.overview.loss")
            : t("console.finance.overview.profit"),
          f.netMinor,
        )}
      </p>
      <PnlTable
        caption={t("console.finance.overview.perMonth")}
        first={t("console.finance.overview.month")}
        m={m}
        rows={o.report.months.map((x) => ({ key: x.month, label: monthLabel(x.month), f: x }))}
      />
    </section>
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
          {/* No use yet: no figure, and the words say why (never a display-face phrase in a tile). */}
          <MetricKpi
            display={
              f.weeksOfCover === null
                ? undefined
                : t("console.finance.overview.credits.weeks", {
                    count: Math.floor(f.weeksOfCover),
                  })
            }
            emptyNote={t("console.finance.overview.credits.noUseWhy")}
            label={t("console.finance.overview.credits.cover")}
            tone={f.weeksOfCover !== null && f.weeksOfCover < 2 ? "warning" : undefined}
            value={f.weeksOfCover === null ? null : Math.floor(f.weeksOfCover)}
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

/** Where "Set budget" opens: a route drawer over this page (ui.md 5f), with the page's branch. */
export const BUDGET_ROUTE = "/finance/overview/budgets/new";

/**
 * Budget vs actual for the period, most over budget first. A budget is set in a route drawer
 * (ui.md 5f: create and edit open as route drawers, never as a form on a read page), so a reload or
 * a shared link reopens it over this page.
 */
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
  const navigate = useNavigate();
  const setBudget = () =>
    void navigate({
      pathname: BUDGET_ROUTE,
      search: branch ? `?${new URLSearchParams({ branch }).toString()}` : "",
    });
  return (
    <Panel
      action={
        canEdit.can && setup ? (
          <Button size="sm" variant="secondary" onPress={setBudget}>
            {t("console.finance.overview.budgets.set")}
          </Button>
        ) : undefined
      }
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
    </Panel>
  );
}

/**
 * /finance/overview/budgets/new: the budget form as a route drawer over the overview. `?branch=`
 * preselects the branch the page was showing; one the academy doesn't have is ignored.
 */
export function FinanceBudgetRoute() {
  const t = useT();
  const canEdit = useFinanceCan("expenses.manage");
  const setup = useFinanceSetup();
  const [params] = useSearchParams();
  const asked = params.get("branch");
  const s = setup.data;
  const branch = asked && s?.branches.some((b) => b.id === asked) ? asked : null;
  return (
    <RouteDrawer
      ariaLabel={t("console.finance.overview.budgets.form.title")}
      kind="finance-budget"
      size="md"
    >
      {!canEdit.can ? (
        <ResourceDrawer title={t("console.finance.overview.budgets.form.title")}>
          <NoAccess what={t("console.finance.overview.noAccessWhat")} />
        </ResourceDrawer>
      ) : setup.isError ? (
        <ResourceDrawer title={t("console.finance.overview.budgets.form.title")}>
          <ErrorNote error={setup.error} onRetry={() => void setup.refetch()} />
        </ResourceDrawer>
      ) : s ? (
        <BudgetDrawer key={branch ?? "all"} branch={branch} setup={s} />
      ) : (
        <ResourceDrawer title={t("console.finance.overview.budgets.form.title")}>
          <RowsSkeleton />
        </ResourceDrawer>
      )}
    </RouteDrawer>
  );
}

interface BudgetValues {
  branchScopeId: string | null;
  categoryId: string | null;
  period: string | null;
  amountMinor: number | null;
}

const BUDGET_FORM = "finance-budget-form";

function BudgetDrawer({ setup, branch }: { setup: FinanceSetup; branch: string | null }) {
  const t = useT();
  const overlay = useRouteOverlay();
  const monthLabel = useMonthLabel();
  const { toastError } = useCommerceToasts();
  const save = useSaveBudget();
  // The academy's month, not UTC's (ACA-1213).
  const thisMonth = academyToday().slice(0, 7);
  const [year = 1970, month = 1] = thisMonth.split("-").map(Number);
  // Two months ahead back to nine ago — budgets are mostly set for the months to come.
  const months = recentMonths(12, new Date(Date.UTC(year, month - 1 + 2, 1)));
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
    const { branchScopeId, categoryId, period, amountMinor } = v;
    if (Object.keys(e).length || !branchScopeId || !categoryId || !period || amountMinor === null)
      return;
    try {
      await save.mutateAsync({ branchScopeId, categoryId, period, amountMinor });
      notify.success(
        v.amountMinor === 0
          ? t("console.finance.overview.budgets.form.cleared")
          : t("console.finance.overview.budgets.form.saved"),
      );
      overlay.handleSuccess();
    } catch (err) {
      toastError(err);
    }
  };
  return (
    <ResourceDrawer
      primary={{
        label: t("console.finance.overview.budgets.form.submit"),
        form: BUDGET_FORM,
        isPending: save.isPending,
      }}
      subtitle={t("console.finance.overview.budgets.description")}
      title={t("console.finance.overview.budgets.form.title")}
    >
      <form
        aria-label={t("console.finance.overview.budgets.form.title")}
        className="grid gap-4"
        id={BUDGET_FORM}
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
          onChange={(x) => setV({ ...v, branchScopeId: typeof x === "string" ? x : null })}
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
          onChange={(x) => setV({ ...v, categoryId: typeof x === "string" ? x : null })}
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
          onChange={(x) => setV({ ...v, period: typeof x === "string" ? x : null })}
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
          onChange={(x) => setV({ ...v, amountMinor: typeof x === "number" ? x : null })}
        />
      </form>
    </ResourceDrawer>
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
