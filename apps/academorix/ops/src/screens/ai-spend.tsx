import type { AiPlatformBudget, AiSpendRow } from "@academorix/api";
import { useAiOperatorSpend } from "@academorix/api/react";
import { Label, Link, ProgressBar } from "@heroui/react";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import { KPI } from "@heroui-pro/react/kpi";
import { useState } from "react";

import { OpsGrid } from "@/components/ops-grid/ops-grid";
import { AiMark } from "@/components/ai-mark/ai-mark";
import { matchesAcademy } from "@/functions/filter.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  Choice,
  Empty,
  Facts,
  LoadError,
  Loading,
  PageHeader,
  RefreshAction,
  SearchBox,
  Section,
  StatusNote,
  Toolbar,
} from "@/components/ui";

/*
 * AI spend (plan ai-full-scope §8 / §11, ADR 0038; runbook apps/academorix/docs/src/internal/runbooks/ai-operator.md): for each
 * academy and month, the AI credits it was charged and what the provider calls cost us at list
 * price (every outcome, errors and stops included). Counts and money only — no member, question
 * or child. Provider cost arrives in micro-US$ and is shown as US$ (integer cents, formatMoney).
 *
 * The platform block (ACA-1400, AI-D15) comes first: the owner's monthly ceiling
 * (`ai.budget.monthlyCapMicros`) read now against this month's spend, the 80% / 100% operator
 * alerts already sent, the platform's own calls and the public help chat's daily cap. The same
 * figures the alert email, the log line and the gates use (services/platform/ai/src/modules/ai/services/budget.service.ts); the
 * ceiling is changed in Flags, never here.
 */

type Months = "1" | "3" | "6" | "12";

/** Micro-US$ → integer US cents for the money formatter. */
const cents = (micros: number) => Math.round(micros / 10_000);

type I18n = ReturnType<typeof useI18n>;

/** The grid's columns. A module-level function, not a component's local: its cells are not components defined during render. */
function spendColumns({
  t,
  format,
  usd,
}: Pick<I18n, "t" | "format"> & {
  usd: (micros: number) => string;
}): DataGridColumn<AiSpendRow>[] {
  return [
    {
      id: "academy",
      header: t("ops.ai.spend.col.academy"),
      isRowHeader: true,
      cell: (r) => (
        <Link className="font-medium" href={`/tenants/${r.tenantId}`}>
          {r.name || r.tenantId}
        </Link>
      ),
    },
    {
      id: "month",
      header: t("ops.ai.spend.col.month"),
      cell: (r) => <span dir="ltr">{r.month}</span>,
    },
    {
      id: "credits",
      header: t("ops.ai.spend.col.credits"),
      align: "end",
      cell: (r) => <span className="tabular-nums">{format.number(r.credits)}</span>,
    },
    {
      id: "cost",
      header: t("ops.ai.spend.col.cost"),
      align: "end",
      cell: (r) => <span className="tabular-nums">{usd(r.costMicros)}</span>,
    },
    {
      id: "calls",
      header: t("ops.ai.spend.col.calls"),
      align: "end",
      cell: (r) => <span className="tabular-nums">{format.number(r.calls)}</span>,
    },
  ];
}

export function AiSpendScreen() {
  const { t, format } = useI18n();
  const [months, setMonths] = useState<Months>("3");
  const [search, setSearch] = useState("");
  const q = useAiOperatorSpend(Number(months));
  const usd = (micros: number) => format.money({ amountMinor: cents(micros), currency: "USD" });

  const columns = spendColumns({ t, format, usd });

  return (
    <div className="space-y-6">
      <PageHeader
        actions={<RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />}
        description={t("ops.ai.spend.desc")}
        title={t("ops.ai.spend.title")}
      />
      <Toolbar>
        <Choice<Months>
          label={t("ops.ai.spend.months")}
          options={(["1", "3", "6", "12"] as const).map((id) => ({
            id,
            label: t("ops.ai.spend.monthsOption", { count: Number(id) }),
          }))}
          value={months}
          onChange={setMonths}
        />
        <SearchBox label={t("ops.tenants.search")} value={search} onChange={setSearch} />
      </Toolbar>
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <LoadError onRetry={() => void q.refetch()} />
      ) : (
        <>
          <PlatformBlock
            budget={q.data.platform}
            ownCostMicros={
              q.data.totals.find((m) => m.month === q.data.platform.month)?.platformCostMicros ?? 0
            }
            usd={usd}
          />
          <SpendBody
            rows={q.data.rows}
            search={search}
            columns={columns}
            thisMonth={q.data.months[0] ?? ""}
            usd={usd}
          />
        </>
      )}
    </div>
  );
}

type BudgetState = "none" | "under" | "warned" | "reached";

/** Where this month's spend stands against the ceiling; the words say it, the colour only echoes. */
function budgetState(b: AiPlatformBudget): BudgetState {
  if (b.capMicros <= 0) return "none";
  if (b.reached) return "reached";
  return b.alertsSent.includes(80) || (b.percent ?? 0) >= 80 ? "warned" : "under";
}

const STATE_TONE = {
  none: "default",
  under: "success",
  warned: "warning",
  reached: "danger",
} as const satisfies Record<BudgetState, "default" | "success" | "warning" | "danger">;

const STATE_TITLE = {
  none: "ops.ai.spend.platform.state.none",
  under: "ops.ai.spend.platform.state.under",
  warned: "ops.ai.spend.platform.state.warned",
  reached: "ops.ai.spend.platform.state.reached",
} as const satisfies Record<BudgetState, string>;

/** The platform block: the owner's cap reading, the alerts sent, the platform's own spend. */
function PlatformBlock({
  budget,
  ownCostMicros,
  usd,
}: {
  budget: AiPlatformBudget;
  ownCostMicros: number;
  usd: (micros: number) => string;
}) {
  const { t, format } = useI18n();
  const state = budgetState(budget);
  const capped = budget.capMicros > 0;
  const shown = Math.min(100, Math.max(0, budget.percent ?? 0));
  return (
    <Section
      actions={
        <Link className="font-medium" href="/flags">
          {t("ops.ai.spend.platform.change")}
        </Link>
      }
      title={t("ops.ai.spend.platform.title")}
    >
      <p className="type-small text-muted">{t("ops.ai.spend.platform.desc")}</p>
      <StatusNote
        body={
          state === "none"
            ? undefined
            : t("ops.ai.spend.platform.ofCap", {
                spend: usd(budget.spendMicros),
                cap: usd(budget.capMicros),
              })
        }
        status={STATE_TONE[state]}
        title={t(STATE_TITLE[state])}
      />
      {capped ? (
        <ProgressBar
          aria-label={t("ops.ai.spend.platform.meter")}
          color={STATE_TONE[state]}
          maxValue={100}
          minValue={0}
          size="sm"
          value={shown}
          valueLabel={format.percent((budget.percent ?? 0) / 100)}
        >
          <div className="flex items-center justify-between gap-3 type-small">
            <Label className="min-w-0 truncate font-medium">
              {t("ops.ai.spend.platform.meter")}
            </Label>
            <ProgressBar.Output className="shrink-0 type-data text-muted tabular-nums" />
          </div>
          <ProgressBar.Track>
            <ProgressBar.Fill />
          </ProgressBar.Track>
        </ProgressBar>
      ) : null}
      <Facts
        items={[
          {
            label: t("ops.ai.spend.platform.spent"),
            value: <span className="tabular-nums">{usd(budget.spendMicros)}</span>,
          },
          {
            label: t("ops.ai.spend.platform.cap"),
            value: capped ? (
              <span className="tabular-nums">{usd(budget.capMicros)}</span>
            ) : (
              t("ops.ai.spend.platform.noCap")
            ),
          },
          {
            label: t("ops.ai.spend.platform.alerts"),
            value:
              budget.alertsSent.length === 0
                ? t("ops.ai.spend.platform.alertsNone")
                : budget.alertsSent.map((p) => format.percent(p / 100)).join(" · "),
          },
          {
            label: t("ops.ai.spend.platform.own"),
            value: <span className="tabular-nums">{usd(ownCostMicros)}</span>,
          },
          {
            label: t("ops.ai.spend.platform.publicToday"),
            value:
              budget.publicDailyCapMicros > 0 ? (
                <span className="tabular-nums">
                  {t("ops.ai.spend.platform.ofCap", {
                    spend: usd(budget.publicTodayMicros),
                    cap: usd(budget.publicDailyCapMicros),
                  })}
                </span>
              ) : (
                t("ops.ai.spend.platform.publicOff")
              ),
          },
        ]}
      />
      <p className="type-caption text-muted">{t("ops.ai.spend.platform.note")}</p>
    </Section>
  );
}

function SpendBody({
  rows,
  search,
  columns,
  thisMonth,
  usd,
}: {
  rows: readonly AiSpendRow[];
  search: string;
  columns: DataGridColumn<AiSpendRow>[];
  thisMonth: string;
  usd: (micros: number) => string;
}) {
  const { t, format } = useI18n();
  const shown = rows.filter((r) => matchesAcademy(search, { name: r.name, slug: r.tenantId }));
  const now = rows.filter((r) => r.month === thisMonth);
  const tiles = [
    {
      id: "credits",
      label: t("ops.ai.spend.thisMonthCredits"),
      value: format.number(now.reduce((n, r) => n + r.credits, 0)),
    },
    {
      id: "cost",
      label: t("ops.ai.spend.thisMonthCost"),
      value: usd(now.reduce((n, r) => n + r.costMicros, 0)),
    },
    {
      id: "academies",
      label: t("ops.ai.spend.thisMonthAcademies"),
      value: format.number(now.filter((r) => r.calls > 0).length),
    },
  ];
  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {tiles.map((x) => (
          <KPI key={x.id} className="min-w-0 bg-surface">
            <KPI.Header>
              <KPI.Title className="flex items-center gap-1.5 truncate">
                <AiMark height={14} width={14} />
                {x.label}
              </KPI.Title>
            </KPI.Header>
            <KPI.Content className="grid-cols-1">
              <span className="type-title truncate leading-tight tabular-nums">{x.value}</span>
            </KPI.Content>
          </KPI>
        ))}
      </div>
      <p className="type-caption text-muted">{t("ops.ai.spend.note")}</p>
      {shown.length === 0 ? (
        <Empty>{t("ops.ai.spend.empty")}</Empty>
      ) : (
        <OpsGrid<AiSpendRow>
          aria-label={t("ops.ai.spend.title")}
          columns={columns}
          contentClassName="min-w-[720px]"
          data={[...shown]}
          getRowId={(r) => `${r.tenantId}:${r.month}`}
        />
      )}
    </>
  );
}
