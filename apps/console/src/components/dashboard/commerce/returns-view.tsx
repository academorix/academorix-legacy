import type { ReturnView } from "@academorix/api";
import { useAdminReturns, useAdvanceReturns } from "@academorix/api/react";
import { RETURN_REASONS, type ReturnId, type ReturnStatus } from "@academorix/domain";
import { useState } from "react";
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
import { plural } from "../labels";
import {
  NoAccess,
  NotePrompt,
  RETURN_ACTION,
  RETURN_STATUS,
  ReturnStatusPill,
  runBulk,
  useCommerceCan,
} from "./kit";

/*
 * /returns — kit returns: requested → approved → received → refunded | exchanged (or
 * rejected). Bulk and row actions follow each return's `nextStatuses`; a mixed
 * selection is sent as-is and the server reports the ones that can't move.
 * Rejecting asks for a note (the family sees it).
 */

const reasonLabel = (code: string) => RETURN_REASONS.find((r) => r.code === code)?.label ?? code;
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

const COLUMNS: readonly ResourceColumn<ReturnView>[] = [
  {
    id: "item",
    header: "Item",
    isPrimary: true,
    sortable: true,
    value: (r) => `${r.itemName} × ${r.quantity}`,
    cell: (r) => (
      <span className="font-semibold">
        {r.itemName} <span className="type-data text-muted">× {r.quantity}</span>
      </span>
    ),
  },
  { id: "payer", header: "Payer", sortable: true, card: "subtitle", value: (r) => r.payer.name },
  {
    id: "order",
    header: "Order",
    sortable: true,
    value: (r) => r.orderNumber,
    cell: (r) => <span className="type-data">{r.orderNumber}</span>,
  },
  { id: "reason", header: "Reason", card: "field", value: (r) => reasonLabel(r.reason) },
  {
    id: "resolution",
    header: "Wants",
    card: "field",
    value: (r) =>
      r.resolution === "exchange"
        ? `Exchange${r.exchangeVariant ? ` → ${r.exchangeVariant}` : ""}`
        : "Refund",
  },
  {
    id: "requested",
    header: "Requested",
    sortable: true,
    value: (r) => r.requestedAt,
    cell: (r) => <span className="type-data">{formatDate(r.requestedAt.slice(0, 10))}</span>,
  },
  {
    id: "window",
    header: "Window ends",
    sortable: true,
    defaultHidden: true,
    value: (r) => r.windowEndsOn,
    cell: (r) => <span className="type-data">{formatDate(r.windowEndsOn)}</span>,
  },
  {
    id: "status",
    header: "Status",
    sortable: true,
    card: "status",
    value: (r) => RETURN_STATUS[r.status].label,
    cell: (r) => <ReturnStatusPill status={r.status} />,
  },
  {
    id: "next",
    header: "Next",
    value: (r) => r.nextStatuses.map((s) => RETURN_ACTION[s]).join(" / "),
    cell: (r) =>
      r.nextStatuses.length ? (
        <span className="type-small text-muted">
          {r.nextStatuses.map((s) => RETURN_ACTION[s]).join(" · ")}
        </span>
      ) : (
        <span className="text-muted">—</span>
      ),
  },
  { id: "note", header: "Family note", defaultHidden: true, value: (r) => r.note },
];

export function ReturnsView() {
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
      RETURN_STATUS[to].label.toLowerCase(),
    );

  const bulkActions: BulkAction<ReturnView>[] = manage.can
    ? TARGETS.map((to) => ({
        id: to,
        label: RETURN_ACTION[to],
        tone: to === "rejected" ? ("danger" as const) : undefined,
        onAction: (rows) => (to === "rejected" ? setRejecting(rows) : move(rows, to)),
        confirm:
          to === "refunded"
            ? (rows) => ({
                title: `Refund ${plural(rows.length, "return")}?`,
                body: "Each received item is refunded to the original payment (over the threshold it waits for approval).",
                confirmLabel: "Refund",
                tone: "default" as const,
              })
            : undefined,
      }))
    : [];

  const rowActions: RowAction<ReturnView>[] = [
    ...(manage.can
      ? TARGETS.map((to) => ({
          id: to,
          label: RETURN_ACTION[to],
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
                        message: `A ${RETURN_STATUS[r.status].label.toLowerCase()} return can't do this`,
                      },
                    ],
                  }),
                  RETURN_STATUS[to].label.toLowerCase(),
                ),
        }))
      : []),
    { id: "order", label: "Open order", onAction: (r) => void navigate(`/orders/${r.orderId}`) },
  ];

  if (!manage.can)
    return (
      <div className="space-y-6">
        <ResourcePageHeader module="M6" status="live" title="Returns" />
        <NoAccess what="returns" />
      </div>
    );

  const open = (returns.rows ?? []).filter((r) => r.nextStatuses.length > 0).length;

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={returns.rows?.length}
        description={`Kit and merchandise returns inside their return window. ${open ? `${plural(open, "return")} need action.` : "Nothing needs action."}`}
        module="M6"
        status="live"
        title="Returns"
      />
      <ResourceTable
        ariaLabel="Returns"
        bulkActions={bulkActions}
        columns={COLUMNS}
        csvFilename="returns"
        empty={{
          title: "No returns",
          description: "Families request returns from their order in the app.",
          pictogram: "invoice",
        }}
        filters={[
          {
            id: "status",
            label: "Status",
            allLabel: "All statuses",
            options: STATUSES.map((s) => ({ id: s, label: RETURN_STATUS[s].label })),
            match: (r, v) => r.status === v,
          },
        ]}
        getRowId={(r) => r.id}
        initialSort={{ column: "requested", direction: "descending" }}
        resource={returns}
        rowActions={rowActions}
        searchPlaceholder="Item, payer or order"
      />
      <NotePrompt
        required
        confirmLabel="Reject"
        description="Tell the family why — they see this note on the return."
        isOpen={rejecting !== null}
        label="Reason"
        title={
          rejecting && rejecting.length > 1
            ? `Reject ${plural(rejecting.length, "return")}`
            : "Reject return"
        }
        tone="danger"
        onOpenChange={(o) => !o && setRejecting(null)}
        onSubmit={(note) => move(rejecting ?? [], "rejected", note)}
      />
    </div>
  );
}
