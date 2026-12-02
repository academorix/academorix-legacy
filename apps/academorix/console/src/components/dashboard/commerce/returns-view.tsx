import { ResourceKpis } from "@/components/platform";
import type { ReturnView } from "@academorix/api";
import { useAdminReturns, useAdvanceReturns } from "@academorix/api/react";
import type { ReturnId, ReturnStatus } from "@academorix/domain";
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
import {
  NoAccess,
  NotePrompt,
  RETURN_STATUS,
  ReturnStatusPill,
  useCommerceCan,
  useCommerceLabels,
  useCommerceToasts,
} from "./kit";

/*
 * /returns — kit returns: requested → approved → received → refunded | exchanged (or
 * rejected). Bulk and row actions follow each return's `nextStatuses`; a mixed
 * selection is sent as-is and the server reports the ones that can't move.
 * Rejecting asks for a note (the family sees it).
 */

const STATUSES: readonly ReturnStatus[] = [
  "requested",
  "approved",
  "received",
  "refunded",
  "exchanged",
  "rejected",
];
const TARGETS: readonly ReturnStatus[] = [
  "approved",
  "rejected",
  "received",
  "refunded",
  "exchanged",
];

function useReturnColumns() {
  const t = useT();
  const L = useCommerceLabels();
  return useMemo<readonly ResourceColumn<ReturnView>[]>(
    () => [
      {
        id: "item",
        header: t("console.commerce.returns.col.item"),
        isPrimary: true,
        sortable: true,
        value: (r) => `${r.itemName} × ${r.quantity}`,
        cell: (r) => (
          <span className="font-semibold">
            {r.itemName} <span className="type-data text-muted">× {r.quantity}</span>
          </span>
        ),
      },
      {
        id: "payer",
        header: t("console.commerce.returns.col.payer"),
        sortable: true,
        card: "subtitle",
        value: (r) => r.payer.name,
      },
      {
        id: "order",
        header: t("console.commerce.returns.col.order"),
        sortable: true,
        value: (r) => r.orderNumber,
        cell: (r) => <span className="type-data">{r.orderNumber}</span>,
      },
      {
        id: "reason",
        header: t("console.commerce.returns.col.reason"),
        card: "field",
        value: (r) => L.returnReason(r.reason),
      },
      {
        id: "resolution",
        header: t("console.commerce.returns.col.wants"),
        card: "field",
        value: (r) =>
          r.resolution === "exchange"
            ? r.exchangeVariant
              ? t("console.commerce.returns.exchangeTo", { variant: r.exchangeVariant })
              : t("console.commerce.returns.exchange")
            : t("console.commerce.returns.refund"),
      },
      {
        id: "requested",
        header: t("console.commerce.returns.col.requested"),
        sortable: true,
        value: (r) => r.requestedAt,
        cell: (r) => <span className="type-data">{formatDate(r.requestedAt.slice(0, 10))}</span>,
      },
      {
        id: "window",
        header: t("console.commerce.returns.col.windowEnds"),
        sortable: true,
        defaultHidden: true,
        value: (r) => r.windowEndsOn,
        cell: (r) => <span className="type-data">{formatDate(r.windowEndsOn)}</span>,
      },
      {
        id: "status",
        header: t("console.commerce.returns.col.status"),
        sortable: true,
        card: "status",
        value: (r) => L.returnStatus(r.status),
        cell: (r) => <ReturnStatusPill status={r.status} />,
      },
      {
        id: "next",
        header: t("console.commerce.returns.col.next"),
        value: (r) => r.nextStatuses.map((s) => L.returnAction(s)).join(" / "),
        cell: (r) =>
          r.nextStatuses.length ? (
            <span className="type-small text-muted">
              {r.nextStatuses.map((s) => L.returnAction(s)).join(" · ")}
            </span>
          ) : (
            <span className="text-muted">—</span>
          ),
      },
      {
        id: "note",
        header: t("console.commerce.returns.col.familyNote"),
        defaultHidden: true,
        value: (r) => r.note,
      },
    ],
    [t, L],
  );
}

export function ReturnsView() {
  const t = useT();
  const L = useCommerceLabels();
  const { runBulk } = useCommerceToasts();
  const columns = useReturnColumns();
  const navigate = useNavigate();
  const manage = useCommerceCan("returns.manage");
  const list = useAdminReturns();
  const returns = useResource<ReturnView>({
    noun: "return",
    plural: "returns",
    module: "M6",
    list,
  });
  const advance = useAdvanceReturns();
  const [rejecting, setRejecting] = useState<readonly ReturnView[] | null>(null);

  const move = (rows: readonly ReturnView[], to: ReturnStatus, note?: string) =>
    runBulk(
      () =>
        advance.mutateAsync({
          returnIds: rows.map((r) => r.id as ReturnId),
          to,
          note: note ?? null,
        }),
      `return.${to}`,
      RETURN_STATUS[to].label.toLowerCase(),
    );

  const bulkActions: BulkAction<ReturnView>[] = manage.can
    ? TARGETS.map((to) => ({
        id: to,
        label: L.returnAction(to),
        tone: to === "rejected" ? ("danger" as const) : undefined,
        onAction: (rows) => (to === "rejected" ? setRejecting(rows) : move(rows, to)),
        confirm:
          to === "refunded"
            ? (rows) => ({
                title: t("console.commerce.returns.refundConfirm.title", { count: rows.length }),
                body: t("console.commerce.returns.refundConfirm.body"),
                confirmLabel: t("console.commerce.returns.refund"),
                tone: "default" as const,
              })
            : undefined,
      }))
    : [];

  const rowActions: RowAction<ReturnView>[] = [
    ...(manage.can
      ? TARGETS.map((to) => ({
          id: to,
          label: L.returnAction(to),
          tone: to === "rejected" ? ("danger" as const) : undefined,
          onAction: (r: ReturnView) =>
            r.nextStatuses.includes(to)
              ? to === "rejected"
                ? setRejecting([r])
                : move([r], to)
              : runBulk(
                  async () => ({
                    ok: [],
                    failed: [
                      {
                        id: r.id,
                        message: t("console.commerce.returns.cantMove", {
                          status: L.returnStatus(r.status).toLowerCase(),
                        }),
                      },
                    ],
                  }),
                  `return.${to}`,
                  RETURN_STATUS[to].label.toLowerCase(),
                ),
        }))
      : []),
    {
      id: "order",
      label: t("console.commerce.returns.openOrder"),
      onAction: (r) => void navigate(`/commerce/orders/${r.orderId}`),
    },
  ];

  if (!manage.can)
    return (
      <div className="space-y-6">
        <ResourcePageHeader module="M6" status="live" title={t("console.commerce.returns.title")} />
        <NoAccess what={t("console.commerce.returns.noAccessWhat")} />
      </div>
    );

  const open = (returns.rows ?? []).filter((r) => r.nextStatuses.length > 0).length;

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={returns.rows?.length}
        description={
          open
            ? t("console.commerce.returns.descriptionOpen", { count: open })
            : t("console.commerce.returns.descriptionClear")
        }
        module="M6"
        status="live"
        title={t("console.commerce.returns.title")}
      />
      <ResourceKpis
        items={[
          { id: "total", label: t("console.commerce.returns.kpi.total"), value: (r) => r.length },
          {
            id: "requested",
            label: t("console.commerce.returns.kpi.requested"),
            warn: "warning",
            value: (r) => r.filter((x) => x.status === "requested").length,
          },
          {
            id: "inProgress",
            label: t("console.commerce.returns.kpi.inProgress"),
            value: (r) =>
              r.filter((x) => x.status === "approved" || x.status === "received").length,
          },
          {
            id: "resolved",
            label: t("console.commerce.returns.kpi.resolved"),
            value: (r) =>
              r.filter((x) => x.status === "refunded" || x.status === "exchanged").length,
          },
        ]}
        label={t("console.commerce.returns.kpi.label")}
        rows={returns.rows}
      />
      <ResourceTable
        ariaLabel={t("console.commerce.returns.title")}
        bulkActions={bulkActions}
        columns={columns}
        csvFilename="returns"
        empty={{
          title: t("console.commerce.returns.empty.title"),
          description: t("console.commerce.returns.empty.description"),
          pictogram: "invoice",
        }}
        filters={[
          {
            id: "status",
            label: t("console.commerce.returns.col.status"),
            allLabel: t("console.commerce.returns.filter.allStatuses"),
            options: STATUSES.map((s) => ({ id: s, label: L.returnStatus(s) })),
            match: (r, v) => r.status === v,
          },
        ]}
        getRowId={(r) => r.id}
        initialSort={{ column: "requested", direction: "descending" }}
        resource={returns}
        rowActions={rowActions}
        searchPlaceholder={t("console.commerce.returns.search")}
      />
      <NotePrompt
        required
        confirmLabel={t("console.commerce.returns.reject.confirm")}
        description={t("console.commerce.returns.reject.description")}
        isOpen={rejecting !== null}
        label={t("console.commerce.returns.reject.label")}
        title={
          rejecting && rejecting.length > 1
            ? t("console.commerce.returns.reject.titleMany", { count: rejecting.length })
            : t("console.commerce.returns.reject.titleOne")
        }
        tone="danger"
        onOpenChange={(o) => !o && setRejecting(null)}
        onSubmit={(note) => move(rejecting ?? [], "rejected", note)}
      />
    </div>
  );
}
