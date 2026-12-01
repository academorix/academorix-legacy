import type { OperatorFeeTotal, OperatorPayments } from "@academorix/api";
import { useOperatorPayments } from "@academorix/api/react";
import { CircleCheck, CircleDashed, Hourglass, TriangleExclamation } from "@gravity-ui/icons";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import { useState } from "react";
import { Link } from "react-router";

import { ListScreen } from "@/components/list-screen/list-screen";
import { OpsGrid } from "@/components/ops-grid/ops-grid";
import { KpiTile, KpiTiles } from "@/components/kpi-tiles/kpi-tiles";
import { ToneChip, type ChipIcon, type ChipTone } from "@/components/tone-chip/tone-chip";
import { matchesAcademy } from "@/functions/filter.function";
import { useI18n } from "@/components/i18n/i18n";
import { LoadError, Loading } from "@/components/ui";

/** Each Connect state as a tone and an icon; the two grey states differ by icon, not colour. */
const STATE_STYLE = {
  active: { tone: "success", icon: CircleCheck },
  restricted: { tone: "warning", icon: TriangleExclamation },
  onboarding: { tone: "default", icon: Hourglass },
  not_started: { tone: "default", icon: CircleDashed },
} as const satisfies Record<string, { tone: ChipTone; icon: ChipIcon }>;

type I18n = ReturnType<typeof useI18n>;

const feesText = (format: I18n["format"], list: readonly OperatorFeeTotal[]): string =>
  list.length === 0
    ? "—"
    : list.map((f) => format.money({ amountMinor: f.feeMinor, currency: f.currency })).join(" · ");

/** The payments grid's columns. A module-level function, not a component's local: its cells are not components defined during render. */
function paymentColumns({
  t,
  format,
}: Pick<I18n, "t" | "format">): DataGridColumn<OperatorPayments>[] {
  const yesNo = (v: boolean) => (v ? t("ops.pay.yes") : t("ops.pay.no"));
  return [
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
    { id: "fees", header: t("ops.pay.col.fees30d"), cell: (p) => feesText(format, p.fees30d) },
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
}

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
  const fees = (list: readonly OperatorFeeTotal[]) => feesText(format, list);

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

  const columns = paymentColumns({ t, format });

  return (
    <ListScreen
      description={t("ops.pay.note")}
      emptyText={t("ops.pay.empty")}
      isEmpty={shown.length === 0}
      kpis={
        <KpiTiles>
          {tiles.map((x) => (
            <KpiTile key={x.id} hint={x.hint} label={x.label} value={x.value} />
          ))}
        </KpiTiles>
      }
      query={q}
      search={{ label: t("ops.tenants.search"), value: search, onChange: setSearch }}
      title={t("ops.pay.title")}
    >
      <OpsGrid<OperatorPayments>
        aria-label={t("ops.pay.title")}
        columns={columns}
        contentClassName="min-w-[960px]"
        data={shown}
        getRowId={(p) => p.tenantId}
      />
    </ListScreen>
  );
}
