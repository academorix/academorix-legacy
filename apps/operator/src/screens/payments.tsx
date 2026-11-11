import type { OperatorFeeTotal, OperatorPayments } from "@academorix/api";
import { useOperatorPayments } from "@academorix/api/react";
import { CircleCheck, CircleDashed, Hourglass, TriangleExclamation } from "@gravity-ui/icons";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { KPI } from "@heroui-pro/react/kpi";
import { useState } from "react";
import { Link } from "react-router";

import { ToneChip, type ChipIcon, type ChipTone } from "@/components/tone-chip";
import { matchesAcademy } from "@/lib/filter";
import { useI18n } from "@/lib/i18n";
import { Empty, LoadError, Loading, PageHeader, RefreshAction, SearchBox, Toolbar } from "@/ui";

/** Each Connect state as a tone and an icon; the two grey states differ by icon, not colour. */
const STATE_STYLE = {
  active: { tone: "success", icon: CircleCheck },
  restricted: { tone: "warning", icon: TriangleExclamation },
  onboarding: { tone: "default", icon: Hourglass },
  not_started: { tone: "default", icon: CircleDashed },
} as const satisfies Record<string, { tone: ChipTone; icon: ChipIcon }>;

/*
 * Payments ops (ADR-0015 module 4): each customer academy's Stripe Connect state, Academorix's
 * application fees over 30 days and open disputes. Read-only; Academorix holds no academy money
 * (direct charges). An academy's live Stripe balance and recent payouts are one click away: its
 * name opens the academy page, where they are read from Stripe on demand and each read is
 * recorded in the operator trail (row 20.19).
 */
export function PaymentsScreen() {
  const { t, format } = useI18n();
  const q = useOperatorPayments();
  const [search, setSearch] = useState("");

  if (q.isPending) return <Loading />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} />;
  const { summary, payments } = q.data;
  const shown = payments.filter((p) => matchesAcademy(search, p));
  const fees = (list: readonly OperatorFeeTotal[]) =>
    list.length === 0
      ? "—"
      : list
          .map((f) => format.money({ amountMinor: f.feeMinor, currency: f.currency }))
          .join(" · ");

  const tiles: { id: string; label: string; value: string; hint?: string }[] = [
    { id: "active", label: t("ops.pay.active"), value: format.number(summary.active) },
    { id: "pending", label: t("ops.pay.pending"), value: format.number(summary.pending) },
    { id: "notStarted", label: t("ops.pay.notStarted"), value: format.number(summary.notStarted) },
    {
      id: "disputes",
      label: t("ops.pay.openDisputes"),
      value: format.number(summary.openDisputes),
      hint: t("ops.pay.evidenceDueSoon", { count: summary.evidenceDueSoon }),
    },
    { id: "fees", label: t("ops.pay.fees30d"), value: fees(summary.fees30d) },
  ];

  const yesNo = (v: boolean) => (v ? t("ops.pay.yes") : t("ops.pay.no"));
  const columns: DataGridColumn<OperatorPayments>[] = [
    {
      id: "name",
      header: t("ops.pay.col.academy"),
      isRowHeader: true,
      cell: (p) => (
        <Link
          aria-label={t("ops.pay.openAcademy", { name: p.name })}
          className="font-medium text-link hover:underline"
          to={`/tenants/${p.tenantId}`}
        >
          {p.name}
        </Link>
      ),
    },
    {
      id: "state",
      header: t("ops.pay.col.connect"),
      cell: (p) =>
        p.available ? (
          <ToneChip
            icon={STATE_STYLE[p.connectState].icon}
            label={t(`ops.pay.state.${p.connectState}`)}
            tone={STATE_STYLE[p.connectState].tone}
          />
        ) : (
          <span className="text-muted">{t("ops.pay.unavailable")}</span>
        ),
    },
    {
      id: "account",
      header: t("ops.pay.col.account"),
      cell: (p) => <code dir="ltr">{p.accountRef ?? "—"}</code>,
    },
    { id: "charges", header: t("ops.pay.col.charges"), cell: (p) => yesNo(p.chargesEnabled) },
    { id: "payouts", header: t("ops.pay.col.payouts"), cell: (p) => yesNo(p.payoutsEnabled) },
    {
      id: "due",
      header: t("ops.pay.col.requirements"),
      cell: (p) => format.number(p.currentlyDueCount),
    },
    { id: "fees", header: t("ops.pay.col.fees30d"), cell: (p) => fees(p.fees30d) },
    {
      id: "disputes",
      header: t("ops.pay.col.disputes"),
      cell: (p) => format.number(p.openDisputes),
    },
    {
      id: "evidence",
      header: t("ops.pay.col.evidenceDue"),
      cell: (p) => (p.nextEvidenceDueBy ? format.date(p.nextEvidenceDueBy) : "—"),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        actions={<RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />}
        description={t("ops.pay.note")}
        title={t("ops.pay.title")}
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {tiles.map((x) => (
          <KPI key={x.id} className="min-w-0 bg-surface">
            <KPI.Header>
              <KPI.Title className="truncate">{x.label}</KPI.Title>
            </KPI.Header>
            <KPI.Content className="grid-cols-1">
              <div className="flex min-w-0 flex-col gap-1">
                <span className="truncate text-2xl leading-tight tabular-nums">{x.value}</span>
                {x.hint ? <span className="text-xs text-muted">{x.hint}</span> : null}
              </div>
            </KPI.Content>
          </KPI>
        ))}
      </div>
      <Toolbar>
        <SearchBox label={t("ops.tenants.search")} value={search} onChange={setSearch} />
      </Toolbar>
      {shown.length === 0 ? (
        <Empty>{t("ops.pay.empty")}</Empty>
      ) : (
        <DataGrid<OperatorPayments>
          aria-label={t("ops.pay.title")}
          columns={columns}
          contentClassName="min-w-[960px]"
          data={shown}
          getRowId={(p) => p.tenantId}
          scrollContainerClassName="overflow-auto"
          variant="secondary"
        />
      )}
    </div>
  );
}
