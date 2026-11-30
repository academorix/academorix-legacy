import type { AiSpendRow } from "@academorix/api";
import { useAiOperatorSpend } from "@academorix/api/react";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import { KPI } from "@heroui-pro/react/kpi";
import { useState } from "react";
import { Link } from "react-router";

import { OpsGrid } from "@/components/ops-grid/ops-grid";
import { AiMark } from "@/components/ai-mark/ai-mark";
import { matchesAcademy } from "@/functions/filter.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  Choice,
  Empty,
  LoadError,
  Loading,
  PageHeader,
  RefreshAction,
  SearchBox,
  Toolbar,
} from "@/components/ui";

/*
 * AI spend (plan ai-full-scope §8 / §11, ADR 0038; runbook apps/academorix/docs/src/internal/runbooks/ai-operator.md): for each
 * academy and month, the AI credits it was charged and what the provider calls cost us at list
 * price (every outcome, errors and stops included). Counts and money only — no member, question
 * or child. Provider cost arrives in micro-US$ and is shown as US$ (integer cents, formatMoney).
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
        <Link className="font-medium text-link hover:underline" to={`/tenants/${r.tenantId}`}>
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
        <SpendBody
          rows={q.data.rows}
          search={search}
          columns={columns}
          thisMonth={q.data.months[0] ?? ""}
          usd={usd}
        />
      )}
    </div>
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
