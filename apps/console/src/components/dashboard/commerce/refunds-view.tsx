import type { RefundView } from "@academorix/api";
import { useAdminOrders, useAdminRefunds, useDecideRefunds } from "@academorix/api/react";
import { REFUND_REASONS, type RefundId, type RefundStatus } from "@academorix/domain";
import { CircleCheck, CircleXmark, TriangleExclamation } from "@gravity-ui/icons";
import { Chip, Tooltip } from "@heroui/react";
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
import { ALL } from "../filters";
import { formatDate } from "../format";
import { moneyTotals, plural } from "../labels";
import {
  MoneyText,
  NoAccess,
  NotePrompt,
  REFUND_STATUS,
  RefundStatusPill,
  runBulk,
  useCommerceCan,
} from "./kit";
import { IssueRefundFlow } from "./refund-flow";

/*
 * /refunds — the approval queue first (pending, oldest first), then every refund.
 * Four-eyes: the server refuses a requester approving their own refund and every
 * decline needs a note; each row carries the server's `can.decide` + `blocker`, shown
 * as a tooltip. `/refunds/new` is the issue-refund drawer (order picker → review).
 */

const reasonLabel = (code: string) => REFUND_REASONS.find((r) => r.code === code)?.label ?? code;
const STATUSES: readonly RefundStatus[] = ["pending_approval", "processed", "rejected"];

function DecisionCell({ r }: { r: RefundView }) {
  if (r.status !== "pending_approval")
    return <span className="type-small text-muted">{r.decidedByName ?? "—"}</span>;
  if (r.can.decide)
    return (
      <Chip color="accent" size="sm" variant="soft">
        <Chip.Label>You can decide</Chip.Label>
      </Chip>
    );
  return (
    <Tooltip delay={150}>
      <Tooltip.Trigger
        aria-label={`Can't decide — ${r.can.blocker ?? "not allowed"}`}
        className="inline-flex rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        <Chip size="sm" variant="soft">
          <TriangleExclamation aria-hidden className="size-3" />
          <Chip.Label>Blocked</Chip.Label>
        </Chip>
      </Tooltip.Trigger>
      <Tooltip.Content placement="top">
        {r.can.blocker ?? "You can't decide this refund."}
      </Tooltip.Content>
    </Tooltip>
  );
}

const COLUMNS: readonly ResourceColumn<RefundView>[] = [
  {
    id: "requested",
    header: "Requested",
    isPrimary: true,
    sortable: true,
    value: (r) => r.requestedAt,
    cell: (r) => (
      <span className="type-data font-semibold whitespace-nowrap">
        {formatDate(r.requestedAt.slice(0, 10))}
      </span>
    ),
  },
  { id: "payer", header: "Payer", sortable: true, card: "subtitle", value: (r) => r.payer.name },
  {
    id: "order",
    header: "Order / invoice",
    value: (r) => r.orderNumber ?? r.invoiceNumber ?? "",
    cell: (r) => <span className="type-data">{r.orderNumber ?? r.invoiceNumber ?? "—"}</span>,
  },
  {
    id: "amount",
    header: "Amount",
    align: "end",
    sortable: true,
    card: "field",
    value: (r) => r.amount.amountMinor,
    cell: (r) => (
      <span className="inline-flex items-center justify-end gap-1.5">
        {r.overThreshold ? (
          <Chip color="warning" size="sm" variant="soft">
            <Chip.Label>Over threshold</Chip.Label>
          </Chip>
        ) : null}
        <MoneyText value={r.amount} />
      </span>
    ),
  },
  {
    id: "destination",
    header: "To",
    value: (r) => (r.destination === "wallet" ? "Wallet" : "Card"),
  },
  { id: "reason", header: "Reason", value: (r) => reasonLabel(r.reason) },
  {
    id: "requestedBy",
    header: "Requested by",
    card: "field",
    value: (r) => `${r.requestedByName} (${r.requestedBy})`,
    cell: (r) => (
      <span>
        {r.requestedByName}
        <span className="type-small block text-muted">
          {r.requestedBy === "family" ? "Family" : "Staff"}
        </span>
      </span>
    ),
  },
  {
    id: "status",
    header: "Status",
    sortable: true,
    card: "status",
    value: (r) => REFUND_STATUS[r.status].label,
    cell: (r) => <RefundStatusPill status={r.status} />,
  },
  {
    id: "decision",
    header: "Decision",
    value: (r) => r.can.blocker ?? r.decidedByName ?? "",
    cell: (r) => <DecisionCell r={r} />,
  },
  {
    id: "creditNote",
    header: "Credit note",
    value: (r) => r.creditNote?.number ?? "",
    cell: (r) =>
      r.creditNote ? (
        <span
          className="type-data"
          title={`Net ${r.creditNote.net.amountMinor} · VAT ${r.creditNote.tax.amountMinor}`}
        >
          {r.creditNote.number}
        </span>
      ) : (
        <span className="text-muted">—</span>
      ),
  },
  { id: "note", header: "Note", defaultHidden: true, value: (r) => r.decisionNote ?? r.note },
];

export function RefundsView() {
  const navigate = useNavigate();
  const request = useCommerceCan("refunds.request");
  const approve = useCommerceCan("invoices.refund");
  const list = useAdminRefunds();
  const refunds = useResource<RefundView>({
    noun: "refund",
    plural: "refunds",
    module: "M6",
    list,
  });
  const decide = useDecideRefunds();
  const [status, setStatus] = useState<string>("pending_approval");
  const [declining, setDeclining] = useState<readonly RefundView[] | null>(null);

  const approveRows = (rows: readonly RefundView[]) =>
    runBulk(
      () => decide.mutateAsync({ refundIds: rows.map((r) => r.id as RefundId), approve: true }),
      "approved",
    );

  const pending = (rows: readonly RefundView[]) =>
    rows.filter((r) => r.status === "pending_approval");

  const bulkActions: BulkAction<RefundView>[] = approve.can
    ? [
        {
          id: "approve",
          label: "Approve",
          icon: <CircleCheck aria-hidden className="size-4" />,
          onAction: (rows) => approveRows(pending(rows)),
          confirm: (rows) => ({
            title: `Approve ${plural(pending(rows).length, "refund")}?`,
            body: `${moneyTotals(pending(rows).map((r) => r.amount))} goes back to the families. Refunds you requested yourself are skipped — someone else must approve them.`,
            confirmLabel: "Approve",
            tone: "default",
          }),
        },
        {
          id: "decline",
          label: "Decline",
          tone: "danger",
          icon: <CircleXmark aria-hidden className="size-4" />,
          onAction: (rows) => setDeclining(pending(rows)),
        },
      ]
    : [];

  const rowActions: RowAction<RefundView>[] = [
    ...(approve.can
      ? [
          {
            id: "approve",
            label: "Approve",
            onAction: (r: RefundView) =>
              r.can.decide
                ? approveRows([r])
                : runBulk(
                    async () => ({
                      ok: [],
                      failed: [{ id: r.id, message: r.can.blocker ?? "Not allowed" }],
                    }),
                    "approved",
                  ),
            confirm: (r: RefundView) => ({
              title: `Approve this refund?`,
              body: `${r.payer.name} gets their money back to their ${r.destination}.`,
              confirmLabel: "Approve",
              tone: "default" as const,
            }),
          },
          {
            id: "decline",
            label: "Decline",
            tone: "danger" as const,
            onAction: (r: RefundView) => setDeclining([r]),
          },
        ]
      : []),
    {
      id: "order",
      label: "Open order",
      onAction: (r) => {
        if (r.orderId) void navigate(`/orders/${r.orderId}`);
      },
    },
  ];

  if (!request.can)
    return (
      <div className="space-y-6">
        <ResourcePageHeader module="M6" status="live" title="Refunds" />
        <NoAccess what="refunds" />
      </div>
    );

  const queue = (refunds.rows ?? []).filter((r) => r.status === "pending_approval");

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={refunds.rows?.length}
        description={
          <>
            Refunds to cards and wallets. Family requests and staff refunds over the approval
            threshold wait here for a second person.{" "}
            {queue.length
              ? `${plural(queue.length, "refund")} (${moneyTotals(queue.map((r) => r.amount))}) waiting.`
              : "Nothing waiting."}
            {!approve.can ? " Your role can request refunds but not approve them." : ""}
          </>
        }
        module="M6"
        primary={{ label: "Issue refund", module: "M6", onPress: () => void navigate("new") }}
        status="live"
        title="Refunds"
      />
      <ResourceTable
        ariaLabel="Refunds"
        bulkActions={bulkActions}
        columns={COLUMNS}
        csvFilename="refunds"
        empty={{ title: "No refunds yet", illustration: "payment" }}
        filters={[
          {
            id: "status",
            label: "Status",
            allLabel: "All refunds",
            options: STATUSES.map((s) => ({
              id: s,
              label: s === "pending_approval" ? "Approval queue" : REFUND_STATUS[s].label,
            })),
            value: status,
            onChange: setStatus,
            match: (r, v) => v === ALL || r.status === v,
          },
        ]}
        getRowId={(r) => r.id}
        initialSort={{
          column: "requested",
          direction: status === "pending_approval" ? "ascending" : "descending",
        }}
        resource={refunds}
        rowActions={rowActions}
        searchPlaceholder="Payer, order, invoice or reason"
      />
      <NotePrompt
        required
        confirmLabel={`Decline ${declining && declining.length > 1 ? plural(declining.length, "refund") : "refund"}`}
        description="The family sees this note. Declined refunds free up the amount again."
        isOpen={declining !== null}
        label="Why is it declined?"
        title="Decline refund"
        tone="danger"
        onOpenChange={(open) => !open && setDeclining(null)}
        onSubmit={(note) =>
          runBulk(
            () =>
              decide.mutateAsync({
                refundIds: (declining ?? []).map((r) => r.id as RefundId),
                approve: false,
                note,
              }),
            "declined",
          )
        }
      />
    </div>
  );
}

export function RefundCreateRoute() {
  const orders = useAdminOrders();
  return <IssueRefundFlow orders={orders.data} />;
}
