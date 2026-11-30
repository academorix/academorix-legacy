import type { AdminOrderRow } from "@academorix/api";
import { useAdminOrders, useTransitionOrders } from "@academorix/api/react";
import { ORDER_KINDS, ORDER_STATUSES, type OrderId, type OrderStatus } from "@academorix/domain";
import { CircleCheck, CircleXmark } from "@gravity-ui/icons";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { useT } from "@/components/i18n/i18n";

import {
  ResourcePageHeader,
  ResourceTable,
  useResource,
  type BulkAction,
  type ResourceColumn,
  type RowAction,
} from "../crud";
import { formatDate } from "../format";
import { filterToggle, KpiStrip, KpiStripSkeleton, MetricKpi } from "../analytics";
import { ALL } from "../filters";
import { moneyTotals } from "../labels";
import {
  MoneyText,
  NoAccess,
  OrderStatusPill,
  useCommerceCan,
  useCommerceLabels,
  useCommerceToasts,
} from "./kit";

/*
 * /orders — every order across the academy (memberships, packs, camps, events, kit).
 * Bulk: mark fulfilled / complete / cancel (the server checks each transition and
 * reports per-order failures). `/commerce/orders/new` is the stepped create (RouteFocusSheet),
 * `/commerce/orders/:id` the detail drawer — both child routes rendered over this page.
 */

function useOrderColumns() {
  const t = useT();
  const L = useCommerceLabels();
  return useMemo<readonly ResourceColumn<AdminOrderRow>[]>(
    () => [
      {
        id: "number",
        header: t("console.commerce.orders.col.order"),
        isPrimary: true,
        sortable: true,
        value: (r) => r.number,
        cell: (r) => <span className="type-data font-semibold whitespace-nowrap">{r.number}</span>,
      },
      {
        id: "payer",
        header: t("console.commerce.orders.col.payer"),
        sortable: true,
        card: "subtitle",
        value: (r) => r.payer.name,
      },
      {
        id: "athletes",
        header: t("console.commerce.orders.col.athletes"),
        value: (r) => r.athleteNames.join(", "),
        cell: (r) => r.athleteNames.join(", ") || <span className="text-muted">—</span>,
      },
      {
        id: "kinds",
        header: t("console.commerce.orders.col.items"),
        value: (r) => r.kinds.map((k) => L.orderKind(k)).join(", "),
      },
      {
        id: "summary",
        header: t("console.commerce.orders.col.summary"),
        defaultHidden: true,
        value: (r) => r.summary,
      },
      {
        id: "status",
        header: t("console.commerce.orders.col.status"),
        sortable: true,
        card: "status",
        value: (r) => L.orderStatus(r.status),
        cell: (r) => <OrderStatusPill status={r.status} />,
      },
      {
        id: "total",
        header: t("console.commerce.orders.col.total"),
        align: "end",
        sortable: true,
        card: "field",
        value: (r) => r.total.amountMinor,
        cell: (r) => <MoneyText value={r.total} />,
      },
      {
        id: "wallet",
        header: t("console.commerce.orders.col.paidWallet"),
        align: "end",
        sortable: true,
        value: (r) => r.paidFromWallet.amountMinor,
        cell: (r) => <MoneyText dashZero value={r.paidFromWallet} />,
      },
      {
        id: "card",
        header: t("console.commerce.orders.col.paidCard"),
        align: "end",
        sortable: true,
        value: (r) => r.paidByCard.amountMinor,
        cell: (r) => <MoneyText dashZero value={r.paidByCard} />,
      },
      {
        id: "refunded",
        header: t("console.commerce.orders.col.refunded"),
        align: "end",
        sortable: true,
        value: (r) => r.refunded.amountMinor,
        cell: (r) => <MoneyText dashZero value={r.refunded} />,
      },
      {
        id: "invoice",
        header: t("console.commerce.orders.col.invoice"),
        defaultHidden: true,
        value: (r) => r.invoiceNumber ?? "",
      },
      {
        id: "scope",
        header: t("console.commerce.orders.col.branch"),
        defaultHidden: true,
        value: (r) => r.scopeName,
      },
      {
        id: "created",
        header: t("console.commerce.orders.col.created"),
        sortable: true,
        card: "field",
        value: (r) => r.createdAt,
        cell: (r) => <span className="type-data">{formatDate(r.createdAt.slice(0, 10))}</span>,
      },
    ],
    [t, L],
  );
}

/** Bulk / row transitions (`verb` is the English bulk-toast fallback). */
const MOVES: readonly { to: OrderStatus; verb: string }[] = [
  { to: "fulfilled", verb: "fulfilled" },
  { to: "completed", verb: "completed" },
  { to: "cancelled", verb: "cancelled" },
];

export function OrdersView() {
  const t = useT();
  const L = useCommerceLabels();
  const { runBulk } = useCommerceToasts();
  const columns = useOrderColumns();
  const navigate = useNavigate();
  const manage = useCommerceCan("orders.manage");
  const list = useAdminOrders();
  const orders = useResource<AdminOrderRow>({
    noun: "order",
    plural: "orders",
    module: "M6",
    list,
  });
  const transition = useTransitionOrders();
  const [status, setStatus] = useState<string>(ALL);
  const toggle = filterToggle(status, setStatus);

  const move = (ids: readonly OrderId[], to: OrderStatus, verb: string) =>
    runBulk(() => transition.mutateAsync({ orderIds: ids, to }), `order.${to}`, verb);
  const moveLabel = (m: (typeof MOVES)[number]) =>
    m.to === "fulfilled"
      ? t("console.commerce.orders.move.markFulfilled")
      : m.to === "completed"
        ? t("console.commerce.orders.move.complete")
        : t("console.commerce.orders.move.cancel");

  const bulkActions: BulkAction<AdminOrderRow>[] = manage.can
    ? MOVES.map((m) => ({
        id: m.to,
        label: moveLabel(m),
        icon:
          m.to === "cancelled" ? (
            <CircleXmark aria-hidden className="size-4" />
          ) : (
            <CircleCheck aria-hidden className="size-4" />
          ),
        tone: m.to === "cancelled" ? ("danger" as const) : undefined,
        onAction: (rows) =>
          move(
            rows.map((r) => r.id),
            m.to,
            m.verb,
          ),
        confirm:
          m.to === "cancelled"
            ? (rows) => ({
                title: t("console.commerce.orders.cancelMany.title", { count: rows.length }),
                body: t("console.commerce.orders.cancelMany.body"),
                confirmLabel: t("console.commerce.orders.cancelMany.confirm"),
              })
            : undefined,
      }))
    : [];

  const rowActions: RowAction<AdminOrderRow>[] = [
    { id: "view", label: t("console.commerce.orders.open"), onAction: (r) => void navigate(r.id) },
    ...(manage.can
      ? MOVES.map((m) => ({
          id: m.to,
          label: moveLabel(m),
          tone: m.to === "cancelled" ? ("danger" as const) : undefined,
          onAction: (r: AdminOrderRow) => move([r.id], m.to, m.verb),
          confirm:
            m.to === "cancelled"
              ? (r: AdminOrderRow) => ({
                  title: t("console.commerce.orders.cancelOne.title", { number: r.number }),
                  body: t("console.commerce.orders.cancelOne.body"),
                  confirmLabel: t("console.commerce.orders.cancelOne.confirm"),
                })
              : undefined,
        }))
      : []),
  ];

  const stats = useMemo(() => {
    const rows = orders.rows ?? [];
    const awaiting = rows.filter((r) => r.status === "pending_payment");
    return {
      awaiting,
      toFulfil: rows.filter((r) => r.status === "paid").length,
      refunds: rows.reduce((n, r) => n + r.pendingRefunds, 0),
      returns: rows.reduce((n, r) => n + r.openReturns, 0),
    };
  }, [orders.rows]);
  const awaitingCurrencies = [...new Set(stats.awaiting.map((r) => r.total.currency))];

  if (!manage.can)
    return (
      <div className="space-y-6">
        <ResourcePageHeader module="M6" status="live" title={t("console.commerce.orders.title")} />
        <NoAccess what={t("console.commerce.orders.noAccessWhat")} />
      </div>
    );

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={orders.rows?.length}
        description={t("console.commerce.orders.description")}
        module="M6"
        primary={{
          label: t("console.commerce.orders.new"),
          module: "M6",
          onPress: () => void navigate("new"),
        }}
        status="live"
        title={t("console.commerce.orders.title")}
      />

      {!orders.rows ? (
        <KpiStripSkeleton count={4} label={t("console.commerce.orders.kpi.label")} />
      ) : (
        <KpiStrip label={t("console.commerce.orders.kpi.label")}>
          <MetricKpi
            currency={awaitingCurrencies.length === 1 ? awaitingCurrencies[0] : undefined}
            detail={t("console.commerce.orders.kpi.orderCount", { count: stats.awaiting.length })}
            display={
              awaitingCurrencies.length > 1
                ? moneyTotals(stats.awaiting.map((r) => r.total))
                : undefined
            }
            kind="money"
            label={t("console.commerce.orders.kpi.awaiting")}
            value={stats.awaiting.reduce((a, r) => a + r.total.amountMinor, 0)}
            {...toggle("pending_payment")}
          />
          <MetricKpi
            detail={t("console.commerce.orders.kpi.toFulfilDetail")}
            label={t("console.commerce.orders.kpi.toFulfil")}
            value={stats.toFulfil}
            {...toggle("paid")}
          />
          <MetricKpi
            detail={t("console.commerce.orders.kpi.refundsDetail")}
            href="/commerce/refunds"
            label={t("console.commerce.orders.kpi.refunds")}
            value={stats.refunds}
          />
          <MetricKpi
            detail={t("console.commerce.orders.kpi.returnsDetail")}
            href="/commerce/returns"
            label={t("console.commerce.orders.kpi.returns")}
            value={stats.returns}
          />
        </KpiStrip>
      )}

      <ResourceTable
        ariaLabel={t("console.commerce.orders.title")}
        bulkActions={bulkActions}
        columns={columns}
        csvFilename="orders"
        empty={{
          title: t("console.commerce.orders.empty.title"),
          description: t("console.commerce.orders.empty.description"),
          pictogram: "invoice",
        }}
        filters={[
          {
            id: "status",
            label: t("console.commerce.orders.col.status"),
            allLabel: t("console.commerce.orders.filter.allStatuses"),
            options: ORDER_STATUSES.map((s) => ({ id: s, label: L.orderStatus(s) })),
            match: (r, v) => r.status === v,
            value: status,
            onChange: setStatus,
          },
          {
            id: "kind",
            label: t("console.commerce.orders.filter.itemType"),
            allLabel: t("console.commerce.orders.filter.allItems"),
            options: ORDER_KINDS.map((k) => ({ id: k, label: L.orderKind(k) })),
            match: (r, v) => (r.kinds as readonly string[]).includes(v),
          },
        ]}
        displayId={(r) => r.id}
        getRowId={(r) => r.id}
        initialSort={{ column: "created", direction: "descending" }}
        resource={orders}
        rowActions={rowActions}
        searchPlaceholder={t("console.commerce.orders.search")}
        onView={(r) => void navigate(r.id)}
      />
    </div>
  );
}
