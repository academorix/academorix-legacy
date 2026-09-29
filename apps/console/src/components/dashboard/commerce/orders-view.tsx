import type { AdminOrderRow } from "@academorix/api";
import { useAdminOrders, useTransitionOrders } from "@academorix/api/react";
import { ORDER_KINDS, ORDER_STATUSES, type OrderId, type OrderStatus } from "@academorix/domain";
import { CircleCheck, CircleXmark } from "@gravity-ui/icons";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";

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
import { moneyTotals, plural } from "../labels";
import {
  MoneyText,
  NoAccess,
  ORDER_KIND_LABEL,
  ORDER_STATUS,
  OrderStatusPill,
  runBulk,
  useCommerceCan,
} from "./kit";

/*
 * /orders — every order across the academy (memberships, packs, camps, events, kit).
 * Bulk: mark fulfilled / complete / cancel (the server checks each transition and
 * reports per-order failures). `/orders/new` is the stepped create (RouteFocusSheet),
 * `/orders/:id` the detail drawer — both child routes rendered over this page.
 */

const COLUMNS: readonly ResourceColumn<AdminOrderRow>[] = [
  {
    id: "number",
    header: "Order",
    isPrimary: true,
    sortable: true,
    value: (r) => r.number,
    cell: (r) => <span className="type-data font-semibold whitespace-nowrap">{r.number}</span>,
  },
  { id: "payer", header: "Payer", sortable: true, card: "subtitle", value: (r) => r.payer.name },
  {
    id: "athletes",
    header: "Athletes",
    value: (r) => r.athleteNames.join(", "),
    cell: (r) => r.athleteNames.join(", ") || <span className="text-muted">—</span>,
  },
  {
    id: "kinds",
    header: "Items",
    value: (r) => r.kinds.map((k) => ORDER_KIND_LABEL[k]).join(", "),
  },
  {
    id: "summary",
    header: "Summary",
    defaultHidden: true,
    value: (r) => r.summary,
  },
  {
    id: "status",
    header: "Status",
    sortable: true,
    card: "status",
    value: (r) => ORDER_STATUS[r.status].label,
    cell: (r) => <OrderStatusPill status={r.status} />,
  },
  {
    id: "total",
    header: "Total",
    align: "end",
    sortable: true,
    card: "field",
    value: (r) => r.total.amountMinor,
    cell: (r) => <MoneyText value={r.total} />,
  },
  {
    id: "wallet",
    header: "Paid · wallet",
    align: "end",
    sortable: true,
    value: (r) => r.paidFromWallet.amountMinor,
    cell: (r) => <MoneyText dashZero value={r.paidFromWallet} />,
  },
  {
    id: "card",
    header: "Paid · card",
    align: "end",
    sortable: true,
    value: (r) => r.paidByCard.amountMinor,
    cell: (r) => <MoneyText dashZero value={r.paidByCard} />,
  },
  {
    id: "refunded",
    header: "Refunded",
    align: "end",
    sortable: true,
    value: (r) => r.refunded.amountMinor,
    cell: (r) => <MoneyText dashZero value={r.refunded} />,
  },
  {
    id: "invoice",
    header: "Invoice",
    defaultHidden: true,
    value: (r) => r.invoiceNumber ?? "",
  },
  { id: "scope", header: "Branch", defaultHidden: true, value: (r) => r.scopeName },
  {
    id: "created",
    header: "Created",
    sortable: true,
    card: "field",
    value: (r) => r.createdAt,
    cell: (r) => <span className="type-data">{formatDate(r.createdAt.slice(0, 10))}</span>,
  },
];

const MOVES: readonly { to: OrderStatus; label: string; verb: string }[] = [
  { to: "fulfilled", label: "Mark fulfilled", verb: "fulfilled" },
  { to: "completed", label: "Complete", verb: "completed" },
  { to: "cancelled", label: "Cancel", verb: "cancelled" },
];

export function OrdersView() {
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
    runBulk(() => transition.mutateAsync({ orderIds: ids, to }), verb);

  const bulkActions: BulkAction<AdminOrderRow>[] = manage.can
    ? MOVES.map((m) => ({
        id: m.to,
        label: m.label,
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
                title: `Cancel ${plural(rows.length, "order")}?`,
                body: "Only drafts and orders awaiting payment can be cancelled; the rest are reported back.",
                confirmLabel: "Cancel orders",
              })
            : undefined,
      }))
    : [];

  const rowActions: RowAction<AdminOrderRow>[] = [
    { id: "view", label: "Open", onAction: (r) => void navigate(r.id) },
    ...(manage.can
      ? MOVES.map((m) => ({
          id: m.to,
          label: m.label,
          tone: m.to === "cancelled" ? ("danger" as const) : undefined,
          onAction: (r: AdminOrderRow) => move([r.id], m.to, m.verb),
          confirm:
            m.to === "cancelled"
              ? (r: AdminOrderRow) => ({
                  title: `Cancel ${r.number}?`,
                  body: "The order and its unpaid invoice are cancelled. This can't be undone.",
                  confirmLabel: "Cancel order",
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
        <ResourcePageHeader module="M6" status="live" title="Orders" />
        <NoAccess what="orders" />
      </div>
    );

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={orders.rows?.length}
        description="Everything families buy — memberships, session packs, camps, events and kit — with its invoice, payments, refunds and returns."
        module="M6"
        primary={{ label: "New order", module: "M6", onPress: () => void navigate("new") }}
        status="live"
        title="Orders"
      />

      {!orders.rows ? (
        <KpiStripSkeleton count={4} label="Order totals" />
      ) : (
        <KpiStrip label="Order totals">
          <MetricKpi
            currency={awaitingCurrencies.length === 1 ? awaitingCurrencies[0] : undefined}
            detail={plural(stats.awaiting.length, "order")}
            display={
              awaitingCurrencies.length > 1
                ? moneyTotals(stats.awaiting.map((r) => r.total))
                : undefined
            }
            kind="money"
            label="Awaiting payment"
            value={stats.awaiting.reduce((a, r) => a + r.total.amountMinor, 0)}
            {...toggle("pending_payment")}
          />
          <MetricKpi
            detail="Paid, not yet handed over"
            label="To fulfil"
            value={stats.toFulfil}
            {...toggle("paid")}
          />
          <MetricKpi
            detail="Waiting for approval"
            href="/refunds"
            label="Pending refunds"
            value={stats.refunds}
          />
          <MetricKpi
            detail="Kit returns in progress"
            href="/returns"
            label="Open returns"
            value={stats.returns}
          />
        </KpiStrip>
      )}

      <ResourceTable
        ariaLabel="Orders"
        bulkActions={bulkActions}
        columns={COLUMNS}
        csvFilename="orders"
        empty={{
          title: "No orders yet",
          description: "Create an order for a family — a membership, a pack, a camp place or kit.",
          pictogram: "invoice",
        }}
        filters={[
          {
            id: "status",
            label: "Status",
            allLabel: "All statuses",
            options: ORDER_STATUSES.map((s) => ({ id: s, label: ORDER_STATUS[s].label })),
            match: (r, v) => r.status === v,
            value: status,
            onChange: setStatus,
          },
          {
            id: "kind",
            label: "Item type",
            allLabel: "All items",
            options: ORDER_KINDS.map((k) => ({ id: k, label: ORDER_KIND_LABEL[k] })),
            match: (r, v) => (r.kinds as readonly string[]).includes(v),
          },
        ]}
        getRowId={(r) => r.id}
        initialSort={{ column: "created", direction: "descending" }}
        resource={orders}
        rowActions={rowActions}
        searchPlaceholder="Order, payer, athlete or invoice"
        onView={(r) => void navigate(r.id)}
      />
    </div>
  );
}
