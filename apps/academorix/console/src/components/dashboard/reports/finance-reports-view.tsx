import { isApiError, type FxRatesView } from "@academorix/api";
import {
  useAuditLogPages,
  useBudgets,
  useExportLedgerJournal,
  useFinanceOverview,
  useFinanceSetup,
  useFxRates,
  useSessionReport,
} from "@academorix/api/react";
import { expenseAccount, formatMinorPlain, formatMoney } from "@academorix/domain";
import { CircleCheck, CircleExclamation, Lock } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";
import { Link } from "react-router";

import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform/notify";
import { SummaryTable } from "@/components/platform/summary-table";
import { useT } from "@/components/i18n/i18n";
import { useAcademyDefaults } from "@/hooks/use-academy-defaults";

import { SessionReportsPanel } from "../analytics/session-reports";
import { Pill, useCommerceToasts } from "../commerce/kit";
import { ModuleChip } from "../crud";
import { downloadCsv, toCsv } from "../crud/csv";
import { academyToday } from "../datetime";
import { formatDate } from "../format";
import { useMonthLabel } from "../finance-ops/kit";
import { PageShell, PageTabs, ViewSegment } from "../layout";
import { exportQueuedMessage } from "../notifications/running-jobs";
import { ErrorNote, Panel, RowsSkeleton } from "../ui";
import { useReportsCan } from "./kit";

/*
 * /reports/finance (R1-77, ACA-848) — the finance reports in one place: session funding
 * (utilisation, earned revenue, the unused-sessions roll-forward and the per-session
 * reconciliation CSV), budgets against the ledger, the ledger journal export (a background job;
 * the file is offered in the notification centre and the export is listed in Reports → Exports)
 * and currencies (the reporting currency, the entered rates in effect and the movements still
 * waiting for a rate). Every figure is the server's: nothing here recomputes money; amounts are
 * integer minor units shown with formatMoney. The server checks each read (reports.finance,
 * finance.manage, expenses.manage, entitlements.view); a tab the role can't read says so.
 */

type Tab = "sessions" | "budgets" | "ledger" | "currencies";
type Preset = "month" | "last" | "quarter" | "ytd";

// Calendar arithmetic on UTC-midnight instants stays exact; only the current month follows the
// academy's zone (ACA-1213).
const iso = (d: Date) => d.toISOString().slice(0, 10);
export function presetRange(p: Preset, today = academyToday()): { from: string; to: string } {
  const [y = 1970, m1 = 1] = today.split("-").map(Number);
  const mo = m1 - 1;
  const start = (months: number) => iso(new Date(Date.UTC(y, mo - months, 1)));
  const end = (months: number) => iso(new Date(Date.UTC(y, mo - months + 1, 0)));
  if (p === "month") return { from: start(0), to: end(0) };
  if (p === "last") return { from: start(1), to: end(1) };
  if (p === "quarter") return { from: start(2), to: end(0) };
  return { from: `${y}-01-01`, to: end(0) };
}

/** "expense:travel_costs" → "Travel costs" when the category is no longer in the setup. */
const humanAccount = (account: string) => {
  const raw = account.replace(/^expense:/, "").replace(/_/g, " ");
  return raw.charAt(0).toUpperCase() + raw.slice(1);
};

export function FinanceReportsView() {
  const t = useT();
  const can = useReportsCan();

  if (!can.finance)
    return (
      <PageShell title={t("console.reports.finance.title")} variant="list">
        <EmptyState
          action={
            <Link className="type-small font-semibold text-link hover:underline" to="/reports">
              {t("console.reports.finance.back")}
            </Link>
          }
          icon={<Lock aria-hidden className="size-6" />}
          title={t("console.reports.finance.noAccess")}
          why={t("console.reports.finance.noAccessWhy")}
        />
      </PageShell>
    );

  return (
    <PageShell
      actions={<ModuleChip module="M11" status="live" />}
      description={t("console.reports.finance.description")}
      title={t("console.reports.finance.title")}
      variant="list"
    >
      <PageTabs<Tab>
        ariaLabel={t("console.reports.finance.tabs")}
        panelClassName="pt-6"
        tabs={[
          {
            id: "sessions",
            label: t("console.reports.finance.tab.sessions"),
            content: <SessionsTab />,
          },
          {
            id: "budgets",
            label: t("console.reports.finance.tab.budgets"),
            content: <BudgetsTab />,
          },
          {
            id: "ledger",
            label: t("console.reports.finance.tab.ledger"),
            content: <LedgerTab />,
          },
          {
            id: "currencies",
            label: t("console.reports.finance.tab.currencies"),
            content: <CurrenciesTab />,
          },
        ]}
      />
    </PageShell>
  );
}

function PeriodSegment({ value, onChange }: { value: Preset; onChange: (p: Preset) => void }) {
  const t = useT();
  return (
    <ViewSegment<Preset>
      ariaLabel={t("console.reports.finance.period")}
      options={[
        { id: "month", label: t("console.finance.overview.preset.month") },
        { id: "last", label: t("console.finance.overview.preset.last") },
        { id: "quarter", label: t("console.finance.overview.preset.quarter") },
        { id: "ytd", label: t("console.finance.overview.preset.ytd") },
      ]}
      size="sm"
      value={value}
      onChange={onChange}
    />
  );
}

// --- session funding --------------------------------------------------------------------------

function SessionsTab() {
  const t = useT();
  // The panel's own first read (last 30 days by programme), shared through the query cache: it
  // hides itself without entitlements.view, so the tab says why instead of standing empty.
  const [range] = useState(() => ({
    from: academyToday(new Date(Date.now() - 30 * 86_400_000)),
    to: academyToday(),
  }));
  const probe = useSessionReport({ ...range, by: "programme" });
  if (isApiError(probe.error, "permission_denied"))
    return (
      <EmptyState
        icon={<Lock aria-hidden className="size-6" />}
        title={t("console.reports.finance.sessions.noAccess")}
        why={t("console.reports.finance.sessions.noAccessWhy")}
      />
    );
  return (
    <div className="space-y-4">
      <p className="type-small max-w-prose text-muted">
        {t("console.reports.finance.sessionsIntro")}
      </p>
      <SessionReportsPanel />
    </div>
  );
}

// --- budgets against the ledger ---------------------------------------------------------------

function BudgetsTab() {
  const t = useT();
  const monthLabel = useMonthLabel();
  const academy = useAcademyDefaults();
  const [preset, setPreset] = useState<Preset>("quarter");
  const period = presetRange(preset);
  const setup = useFinanceSetup();
  const q = useFinanceOverview(period);
  const cells = useBudgets();

  if (isApiError(q.error, "permission_denied"))
    return (
      <EmptyState
        icon={<Lock aria-hidden className="size-6" />}
        title={t("console.reports.finance.budgets.noAccess")}
        why={t("console.reports.finance.budgets.noAccessWhy")}
      />
    );
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;

  const cur = q.data?.report.currency ?? setup.data?.currency ?? academy.currency;
  const m = (n: number) => formatMoney({ amountMinor: n, currency: cur });
  const names = new Map<string, string>(
    (setup.data?.categories ?? []).map((c) => [expenseAccount(c.code), c.name]),
  );
  const branchNames = new Map<string, string>(
    (setup.data?.branches ?? []).map((b) => [b.id, b.name]),
  );
  const category = (account: string) => names.get(account) ?? humanAccount(account);
  const lines = q.data?.budgets ?? [];
  const sum = (pick: (l: (typeof lines)[number]) => number) =>
    lines.reduce((s, l) => s + pick(l), 0);
  const first = period.from.slice(0, 7);
  const last = period.to.slice(0, 7);
  const inPeriod = (cells.data ?? [])
    .filter((c) => c.period >= first && c.period <= last && c.amountMinor !== 0)
    .sort(
      (a, b) =>
        a.period.localeCompare(b.period) ||
        (branchNames.get(a.branchScopeId) ?? "").localeCompare(
          branchNames.get(b.branchScopeId) ?? "",
        ) ||
        category(a.account).localeCompare(category(b.account)),
    );

  const exportLines = () =>
    downloadCsv(
      `budgets-${period.from}-${period.to}`,
      toCsv<(typeof lines)[number]>(
        [
          {
            id: "category",
            header: t("console.finance.overview.budgets.category"),
            value: (l) => category(l.account),
          },
          { id: "currency", header: t("console.analytics.finance.currency"), value: () => cur },
          {
            id: "budget",
            header: t("console.finance.overview.budgets.budget"),
            value: (l) => formatMinorPlain(l.budgetMinor, cur),
          },
          {
            id: "actual",
            header: t("console.finance.overview.budgets.actual"),
            value: (l) => formatMinorPlain(l.actualMinor, cur),
          },
          {
            id: "variance",
            header: t("console.finance.overview.budgets.variance"),
            value: (l) => formatMinorPlain(l.varianceMinor, cur),
          },
          {
            id: "status",
            header: t("console.finance.overview.budgets.status"),
            value: (l) =>
              l.over
                ? t("console.finance.overview.budgets.over")
                : t("console.finance.overview.budgets.within"),
          },
        ],
        lines,
      ),
    );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodSegment value={preset} onChange={setPreset} />
        <Link className="type-small font-semibold text-link hover:underline" to="/finance/overview">
          {t("console.reports.finance.budgets.setBudgets")}
        </Link>
      </div>

      <Panel
        action={
          lines.length ? (
            <Button
              aria-label={t("console.reports.finance.budgets.exportAria")}
              size="sm"
              variant="secondary"
              onPress={exportLines}
            >
              {t("console.reports.finance.exportCsv")}
            </Button>
          ) : null
        }
        description={t("console.reports.finance.budgets.description")}
        title={t("console.reports.finance.budgets.title")}
      >
        {!q.data ? (
          <RowsSkeleton rows={4} />
        ) : lines.length ? (
          <div className="space-y-3">
            <SummaryTable
              caption={t("console.finance.overview.budgets.caption")}
              columns={[
                {
                  id: "category",
                  header: t("console.finance.overview.budgets.category"),
                  cell: (r) => category(r.account),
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
            <p className="type-small text-muted">
              {t("console.reports.finance.budgets.totals", {
                budget: m(sum((l) => l.budgetMinor)),
                actual: m(sum((l) => l.actualMinor)),
                variance: m(sum((l) => l.varianceMinor)),
              })}
            </p>
          </div>
        ) : (
          <EmptyState
            title={t("console.reports.finance.budgets.empty")}
            why={t("console.reports.finance.budgets.emptyWhy")}
          />
        )}
      </Panel>

      {cells.isError && !isApiError(cells.error, "permission_denied") ? (
        <ErrorNote error={cells.error} onRetry={() => void cells.refetch()} />
      ) : cells.data && inPeriod.length ? (
        <Panel
          bodyClassName="px-0 pb-0"
          description={t("console.reports.finance.budgets.cellsDescription")}
          title={t("console.reports.finance.budgets.cellsTitle")}
        >
          <SummaryTable
            caption={t("console.reports.finance.budgets.cellsTitle")}
            columns={[
              {
                id: "month",
                header: t("console.finance.overview.budgets.form.month"),
                cell: (c) => monthLabel(c.period),
              },
              {
                id: "branch",
                header: t("console.finance.overview.branch"),
                cell: (c) => branchNames.get(c.branchScopeId) ?? "—",
              },
              {
                id: "category",
                header: t("console.finance.overview.budgets.category"),
                cell: (c) => category(c.account),
              },
              {
                id: "amount",
                header: t("console.finance.overview.budgets.budget"),
                align: "end",
                cell: (c) => formatMoney({ amountMinor: c.amountMinor, currency: c.currency }),
              },
            ]}
            getRowId={(c) => c.id}
            rows={inPeriod}
          />
        </Panel>
      ) : null}
    </div>
  );
}

// --- the ledger journal export ------------------------------------------------------------------

function LedgerTab() {
  const t = useT();
  const can = useReportsCan();
  const [preset, setPreset] = useState<Preset>("last");
  const period = presetRange(preset);
  const ledger = useExportLedgerJournal();
  const { toastError } = useCommerceToasts();

  const run = async () => {
    try {
      // A background job: the bell's "Running" group follows it and offers the file when done.
      await ledger.mutateAsync(period);
      notify.info(t("console.finance.overview.ledgerExport.queued"), {
        description: exportQueuedMessage(t),
      });
    } catch (e) {
      toastError(e, t("console.finance.overview.ledgerExport.failed"));
    }
  };

  return (
    <div className="space-y-6">
      <Panel
        description={t("console.reports.finance.ledger.description")}
        title={t("console.reports.finance.ledger.title")}
      >
        <div className="space-y-4">
          <PeriodSegment value={preset} onChange={setPreset} />
          <p className="type-small text-muted">
            {t("console.reports.finance.ledger.range", {
              from: formatDate(period.from),
              to: formatDate(period.to),
            })}
          </p>
          <ul className="type-small list-disc space-y-1 ps-5 text-muted">
            <li>{t("console.reports.finance.ledger.pointColumns")}</li>
            <li>{t("console.reports.finance.ledger.pointSecondFactor")}</li>
            <li>{t("console.reports.finance.ledger.pointWhere")}</li>
          </ul>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              aria-label={t("console.finance.overview.ledgerExport.aria")}
              isPending={ledger.isPending}
              size="sm"
              onPress={() => void run()}
            >
              {t("console.finance.overview.ledgerExport.button")}
            </Button>
          </div>
        </div>
      </Panel>
      {can.history ? <LedgerHistory /> : null}
    </div>
  );
}

/** Earlier ledger journal exports (the audit's `ledger.exported`: who, when, which period). */
function LedgerHistory() {
  const t = useT();
  const q = useAuditLogPages({ action: "ledger.exported", limit: 25 });
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <RowsSkeleton rows={3} />;
  const events = q.data.pages.flatMap((p) => p.items);
  return (
    <Panel
      bodyClassName="px-0 pb-0"
      description={t("console.reports.finance.ledger.historyDescription")}
      title={t("console.reports.finance.ledger.history")}
    >
      {events.length === 0 ? (
        <EmptyState
          title={t("console.reports.finance.ledger.historyEmpty")}
          why={t("console.reports.finance.ledger.historyEmptyWhy")}
        />
      ) : (
        <ul className="divide-y divide-separator">
          {events.map((e) => (
            <li key={e.id} className="px-4 py-3">
              <p className="font-semibold">{e.target.label}</p>
              <p className="type-small text-muted">
                {e.actor.name} · {formatDate(e.occurredAt.slice(0, 10))}
              </p>
            </li>
          ))}
        </ul>
      )}
      {q.hasNextPage ? (
        <div className="p-3">
          <Button
            isPending={q.isFetchingNextPage}
            size="sm"
            variant="ghost"
            onPress={() => void q.fetchNextPage()}
          >
            {t("console.ops.reports.home.loadOlder")}
          </Button>
        </div>
      ) : null}
    </Panel>
  );
}

// --- currencies ----------------------------------------------------------------------------------

/** The newest entered rate per currency (rates come newest first; a correction is a newer entry). */
export function ratesInEffect(
  v: FxRatesView,
): (FxRatesView["rates"][number] & { entries: number })[] {
  const out = new Map<string, FxRatesView["rates"][number] & { entries: number }>();
  for (const r of v.rates) {
    const seen = out.get(r.from);
    if (seen) seen.entries += 1;
    else out.set(r.from, { ...r, entries: 1 });
  }
  return [...out.values()].sort((a, b) => a.from.localeCompare(b.from));
}

function CurrenciesTab() {
  const t = useT();
  const q = useFxRates();
  if (isApiError(q.error, "permission_denied"))
    return (
      <EmptyState
        icon={<Lock aria-hidden className="size-6" />}
        title={t("console.reports.finance.currencies.noAccess")}
        why={t("console.reports.finance.currencies.noAccessWhy")}
      />
    );
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <RowsSkeleton rows={4} />;
  const v = q.data;
  const inEffect = ratesInEffect(v);
  const waiting = v.unconverted.filter((u) => u.count > 0);

  return (
    <div className="space-y-6">
      <Panel
        action={
          <Link
            className="type-small font-semibold text-link hover:underline"
            to="/settings/invoicing"
          >
            {t("console.reports.finance.currencies.manage")}
          </Link>
        }
        description={t("console.reports.finance.currencies.description")}
        title={t("console.reports.finance.currencies.title", { currency: v.reportingCurrency })}
      >
        <div className="space-y-4">
          {waiting.length ? (
            <div className="flex flex-wrap items-center gap-2">
              <Pill
                icon={CircleExclamation}
                label={t("console.reports.finance.currencies.waiting", {
                  count: waiting.reduce((s, u) => s + u.count, 0),
                })}
                tone="warning"
              />
              <span className="type-small text-muted">
                {t("console.reports.finance.currencies.waitingWhy")}
              </span>
            </div>
          ) : (
            <Pill
              icon={CircleCheck}
              label={t("console.reports.finance.currencies.allConverted", {
                currency: v.reportingCurrency,
              })}
              tone="success"
            />
          )}
          {inEffect.length ? (
            <SummaryTable
              caption={t("console.reports.finance.currencies.ratesCaption")}
              columns={[
                {
                  id: "from",
                  header: t("console.analytics.finance.currency"),
                  cell: (r) => r.from,
                },
                {
                  id: "rate",
                  header: t("console.reports.finance.currencies.rate", {
                    currency: v.reportingCurrency,
                  }),
                  align: "end",
                  cell: (r) => <span className="type-data">{r.rate}</span>,
                },
                {
                  id: "since",
                  header: t("console.reports.finance.currencies.since"),
                  cell: (r) => r.rateDate,
                },
                {
                  id: "entries",
                  header: t("console.reports.finance.currencies.entries"),
                  align: "end",
                  cell: (r) => r.entries,
                },
                {
                  id: "waiting",
                  header: t("console.reports.finance.currencies.waitingColumn"),
                  align: "end",
                  cell: (r) => v.unconverted.find((u) => u.currency === r.from)?.count ?? 0,
                },
              ]}
              getRowId={(r) => r.from}
              rows={inEffect}
            />
          ) : (
            <p className="type-small text-muted">
              {t("console.reports.finance.currencies.noRates", { currency: v.reportingCurrency })}
            </p>
          )}
        </div>
      </Panel>

      {waiting.length ? (
        <Panel
          bodyClassName="px-0 pb-0"
          description={t("console.reports.finance.currencies.unconvertedDescription")}
          title={t("console.reports.finance.currencies.unconvertedTitle")}
        >
          <SummaryTable
            caption={t("console.reports.finance.currencies.unconvertedTitle")}
            columns={[
              {
                id: "currency",
                header: t("console.analytics.finance.currency"),
                cell: (u) => u.currency,
              },
              {
                id: "count",
                header: t("console.reports.finance.currencies.waitingColumn"),
                align: "end",
                cell: (u) => u.count,
              },
              {
                id: "rate",
                header: t("console.reports.finance.currencies.rateStatus"),
                cell: (u) =>
                  inEffect.some((r) => r.from === u.currency)
                    ? t("console.reports.finance.currencies.rateSet")
                    : t("console.reports.finance.currencies.rateMissing"),
              },
            ]}
            getRowId={(u) => u.currency}
            rows={waiting}
          />
        </Panel>
      ) : null}
    </div>
  );
}
