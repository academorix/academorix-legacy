import { AttentionChip, LifecycleChip, notify, ResourceKpis } from "@/components/platform";
import { useLinkedRecord } from "@/components/platform/records/use-linked-record";
import { invoicePdfBytes, invoicePdfLang, type RefundView } from "@academorix/api";
import {
  useAdminOrders,
  useAdminRefunds,
  useCreditNotePdf,
  useDecideRefunds,
  useMarkRefundPaidOut,
} from "@academorix/api/react";
import { formatMoney, type RefundId, type RefundStatus } from "@academorix/domain";
import { CircleCheck, CircleXmark } from "@gravity-ui/icons";
import { Button, Tooltip } from "@heroui/react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { useI18n, useT } from "@/components/i18n/i18n";
import { saveFile } from "@/functions/save-file.function";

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
import { moneyTotals } from "../labels";
import {
  MoneyText,
  NoAccess,
  NotePrompt,
  RefundStatusPill,
  useCommerceCan,
  useCommerceLabels,
  useCommerceToasts,
} from "./kit";
import { IssueRefundFlow } from "./refund-flow";
import { approveControl, awaitsDecision } from "./refund-flow-model";

/*
 * /refunds — the approval queue first (pending, oldest first), then every refund.
 * Four-eyes: the server refuses a requester approving their own refund and every
 * decline needs a note; each row carries the server's `can.decide` + `blocker`, shown
 * as a tooltip. `/commerce/refunds/new` is the issue-refund drawer (order picker → review).
 */

const STATUSES: readonly RefundStatus[] = ["pending_approval", "processed", "rejected", "failed"];

const refundId = (r: RefundView) => r.id;

const DESTINATION_KEY = {
  card: "console.commerce.refunds.card",
  wallet: "console.commerce.refunds.wallet",
  cash: "console.money.refund.dest.cash",
  bank_transfer: "console.money.refund.dest.bankTransfer",
  card_terminal: "console.money.refund.dest.cardTerminal",
} as const;

/** A cash / transfer / terminal refund the academy has not handed back yet. */
const payoutDue = (r: RefundView) => r.payout?.status === "pending";

/** The credit note's number as a download link for its PDF (the reader's language). */
function CreditNoteLink({ id, number }: { id: string; number: string }) {
  const { t, locale } = useI18n();
  const pdf = useCreditNotePdf();
  const { toastError } = useCommerceToasts();
  return (
    <Button
      aria-label={t("console.money.creditNote.download", { number })}
      className="type-data h-auto min-w-0 p-0 underline"
      isPending={pdf.isPending}
      size="sm"
      variant="ghost"
      onPress={() =>
        void pdf
          .mutateAsync({ creditNoteId: id, lang: invoicePdfLang(locale) })
          .then((f) =>
            saveFile(f.filename, new Blob([invoicePdfBytes(f)], { type: f.contentType })),
          )
          .catch((e: unknown) => toastError(e, t("console.money.creditNote.downloadFailed")))
      }
    >
      {number}
    </Button>
  );
}

function DecisionCell({ r }: { r: RefundView }) {
  const t = useT();
  if (r.status === "failed" && r.resolution)
    return (
      <span className="type-small text-muted">
        {t(`console.commerce.refunds.resolution.${r.resolution}`)}
      </span>
    );
  if (r.status === "failed" && r.can.decide)
    return (
      <AttentionChip label={t("console.commerce.refunds.failedWaiting")} status="action_required" />
    );
  const control = approveControl(r, true);
  if (control.state === "none")
    return <span className="type-small text-muted">{r.decidedByName ?? "—"}</span>;
  if (control.state === "enabled")
    return (
      <AttentionChip label={t("console.commerce.refunds.decision.canDecide")} status="review" />
    );
  // The requester can never approve their own request: shown, not hidden, with the server's reason.
  const reason = control.reason ?? t("console.commerce.refunds.decision.cantDecideThis");
  return (
    <Tooltip delay={150}>
      <Tooltip.Trigger
        aria-label={t("console.commerce.refunds.decision.cantDecide", { reason })}
        className="inline-flex rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        <AttentionChip label={t("console.commerce.refunds.decision.blocked")} status="blocked" />
      </Tooltip.Trigger>
      <Tooltip.Content placement="top">{reason}</Tooltip.Content>
    </Tooltip>
  );
}

function useRefundColumns() {
  const t = useT();
  const L = useCommerceLabels();
  return useMemo<readonly ResourceColumn<RefundView>[]>(
    () => [
      {
        id: "requested",
        header: t("console.commerce.refunds.col.requested"),
        isPrimary: true,
        sortable: true,
        value: (r) => r.requestedAt,
        cell: (r) => (
          <span className="type-data font-semibold whitespace-nowrap">
            {formatDate(r.requestedAt.slice(0, 10))}
          </span>
        ),
      },
      {
        id: "payer",
        header: t("console.commerce.refunds.col.payer"),
        sortable: true,
        card: "subtitle",
        value: (r) => r.payer.name,
      },
      {
        id: "order",
        header: t("console.commerce.refunds.col.order"),
        value: (r) => r.orderNumber ?? r.invoiceNumber ?? "",
        cell: (r) => <span className="type-data">{r.orderNumber ?? r.invoiceNumber ?? "—"}</span>,
      },
      {
        id: "amount",
        header: t("console.commerce.refunds.col.amount"),
        align: "end",
        sortable: true,
        card: "field",
        value: (r) => r.amount.amountMinor,
        cell: (r) => (
          <span className="inline-flex items-center justify-end gap-1.5">
            {r.overThreshold ? (
              <AttentionChip label={t("console.commerce.refunds.overThreshold")} status="warning" />
            ) : null}
            <MoneyText value={r.amount} />
          </span>
        ),
      },
      {
        id: "destination",
        header: t("console.commerce.refunds.col.to"),
        value: (r) => t(DESTINATION_KEY[r.destination] ?? "console.money.refund.dest.other"),
        cell: (r) => (
          <span className="inline-flex flex-wrap items-center gap-1.5">
            {t(DESTINATION_KEY[r.destination] ?? "console.money.refund.dest.other")}
            {r.payout ? (
              r.payout.status === "pending" ? (
                <AttentionChip
                  label={t("console.money.refund.payout.pending")}
                  status="action_required"
                />
              ) : (
                <LifecycleChip label={t("console.money.refund.payout.paid")} status="active" />
              )
            ) : null}
          </span>
        ),
      },
      {
        id: "reason",
        header: t("console.commerce.refunds.col.reason"),
        value: (r) => L.refundReason(r.reason),
      },
      {
        id: "requestedBy",
        header: t("console.commerce.refunds.col.requestedBy"),
        card: "field",
        value: (r) => `${r.requestedByName} (${r.requestedBy})`,
        cell: (r) => (
          <span>
            {r.requestedByName}
            <span className="type-small block text-muted">
              {r.requestedBy === "family"
                ? t("console.commerce.refunds.family")
                : t("console.commerce.refunds.staff")}
            </span>
          </span>
        ),
      },
      {
        id: "status",
        header: t("console.commerce.refunds.col.status"),
        sortable: true,
        card: "status",
        value: (r) => L.refundStatus(r.status),
        cell: (r) => <RefundStatusPill status={r.status} />,
      },
      {
        id: "decision",
        header: t("console.commerce.refunds.col.decision"),
        value: (r) => r.can.blocker ?? r.decidedByName ?? "",
        cell: (r) => <DecisionCell r={r} />,
      },
      {
        id: "creditNote",
        header: t("console.commerce.refunds.col.creditNote"),
        value: (r) => r.creditNote?.number ?? "",
        cell: (r) =>
          r.creditNote ? (
            <span
              className="type-data"
              title={t("console.commerce.refunds.creditNoteTitle", {
                net: r.creditNote.net.amountMinor,
                tax: r.creditNote.tax.amountMinor,
              })}
            >
              <CreditNoteLink id={r.creditNote.id} number={r.creditNote.number} />
              {r.debitNote ? (
                <span
                  className="ms-1 text-danger"
                  title={t("console.commerce.refunds.debitNoteTitle", {
                    number: r.debitNote.number,
                    net: r.debitNote.net.amountMinor,
                    tax: r.debitNote.tax.amountMinor,
                  })}
                >
                  · {r.debitNote.number}
                </span>
              ) : null}
            </span>
          ) : (
            <span className="text-muted">—</span>
          ),
      },
      {
        id: "note",
        header: t("console.commerce.refunds.col.note"),
        defaultHidden: true,
        value: (r) => r.decisionNote ?? r.note,
      },
    ],
    [t, L],
  );
}

export function RefundsView() {
  const t = useT();
  const L = useCommerceLabels();
  const { runBulk } = useCommerceToasts();
  const columns = useRefundColumns();
  const navigate = useNavigate();
  const request = useCommerceCan("refunds.request");
  const approve = useCommerceCan("invoices.refund");
  // `?refund=<id>` (the phone's "Open in console", spec 054 B8) shows that refund only.
  const [list, linkedChip, linked] = useLinkedRecord(useAdminRefunds(), "refund", refundId);
  const refunds = useResource<RefundView>({
    noun: "refund",
    plural: "refunds",
    module: "M6",
    list,
  });
  const decide = useDecideRefunds();
  const [status, setStatus] = useState<string>(linked ? ALL : "pending_approval");
  const [declining, setDeclining] = useState<readonly RefundView[] | null>(null);
  const [payingOut, setPayingOut] = useState<RefundView | null>(null);
  const markPaidOut = useMarkRefundPaidOut();
  const { toastError } = useCommerceToasts();

  const approveRows = (rows: readonly RefundView[]) =>
    runBulk(
      () => decide.mutateAsync({ refundIds: rows.map((r) => r.id as RefundId), approve: true }),
      "approved",
    );

  const pending = (rows: readonly RefundView[]) => rows.filter(awaitsDecision);

  const bulkActions: BulkAction<RefundView>[] = approve.can
    ? [
        {
          id: "approve",
          label: t("console.commerce.refunds.approve"),
          icon: <CircleCheck aria-hidden className="size-4" />,
          onAction: (rows) => approveRows(pending(rows)),
          confirm: (rows) => ({
            title: t("console.commerce.refunds.approveMany.title", { count: pending(rows).length }),
            body: t("console.commerce.refunds.approveMany.body", {
              amount: moneyTotals(pending(rows).map((r) => r.amount)),
            }),
            confirmLabel: t("console.commerce.refunds.approve"),
            tone: "default",
          }),
        },
        {
          id: "decline",
          label: t("console.commerce.refunds.decline"),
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
            label: t("console.commerce.refunds.approve"),
            cost: "money" as const,
            // Only a request that waits for a decision; a blocked one (the requester's own) still
            // shows, and pressing it says why in a toast.
            isAvailable: (r: RefundView) => approveControl(r, true).state !== "none",
            onAction: (r: RefundView) =>
              r.can.decide
                ? approveRows([r])
                : runBulk(
                    async () => ({
                      ok: [],
                      failed: [
                        {
                          id: r.id,
                          message: r.can.blocker ?? t("console.commerce.refunds.notAllowed"),
                        },
                      ],
                    }),
                    "approved",
                  ),
            confirm: (r: RefundView) => {
              const amount = formatMoney(r.amount);
              const manual = r.destination !== "card" && r.destination !== "wallet";
              return {
                title: t("console.money.r118.approve.title", { amount, payer: r.payer.name }),
                body:
                  r.status === "failed"
                    ? t("console.money.r118.approve.bodyFailed", { amount, payer: r.payer.name })
                    : r.destination === "wallet"
                      ? t("console.money.r118.approve.bodyWallet", { amount, payer: r.payer.name })
                      : manual
                        ? t("console.money.r118.approve.bodyManual", {
                            amount,
                            payer: r.payer.name,
                          })
                        : t("console.money.r118.approve.bodyCard", { amount, payer: r.payer.name }),
                confirmLabel: t("console.money.r118.approve.label", { amount }),
                tone: "default" as const,
              };
            },
          },
          {
            id: "decline",
            label: t("console.commerce.refunds.decline"),
            tone: "danger" as const,
            isAvailable: (r: RefundView) => awaitsDecision(r),
            onAction: (r: RefundView) => setDeclining([r]),
          },
        ]
      : []),
    ...(approve.can
      ? [
          {
            id: "paidOut",
            label: t("console.money.refund.markPaidOut"),
            // Only a cash / transfer / terminal refund still to hand back.
            isAvailable: payoutDue,
            onAction: (r: RefundView) => setPayingOut(r),
          },
        ]
      : []),
    {
      id: "order",
      label: t("console.commerce.refunds.openOrder"),
      onAction: (r) => {
        if (r.orderId) void navigate(`/commerce/orders/${r.orderId}`);
      },
    },
  ];

  if (!request.can)
    return (
      <div className="space-y-6">
        <ResourcePageHeader module="M6" status="live" title={t("console.commerce.refunds.title")} />
        <NoAccess what={t("console.commerce.refunds.noAccessWhat")} />
      </div>
    );

  const queue = (refunds.rows ?? []).filter((r) => r.status === "pending_approval");

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={refunds.rows?.length}
        description={
          <>
            {t("console.commerce.refunds.description")}{" "}
            {queue.length
              ? t("console.commerce.refunds.waiting", {
                  count: queue.length,
                  amount: moneyTotals(queue.map((r) => r.amount)),
                })
              : t("console.commerce.refunds.nothingWaiting")}
            {!approve.can ? ` ${t("console.commerce.refunds.requestOnly")}` : ""}
          </>
        }
        module="M6"
        primary={{
          label: t("console.commerce.refunds.issue"),
          module: "M6",
          onPress: () => void navigate("new"),
        }}
        status="live"
        title={t("console.commerce.refunds.title")}
      />
      {linkedChip}
      <ResourceKpis
        items={[
          { id: "total", label: t("console.commerce.refunds.kpi.total"), value: (r) => r.length },
          {
            id: "pending",
            label: t("console.commerce.refunds.kpi.pending"),
            warn: "warning",
            value: (r) => r.filter((x) => x.status === "pending_approval").length,
          },
          {
            id: "pendingValue",
            label: t("console.commerce.refunds.kpi.pendingValue"),
            money: (r) => r.filter((x) => x.status === "pending_approval").map((x) => x.amount),
          },
          {
            id: "payoutDue",
            label: t("console.money.refund.kpi.payoutDue"),
            warn: "warning",
            value: (r) => r.filter(payoutDue).length,
          },
          {
            id: "processed",
            label: t("console.commerce.refunds.kpi.processed"),
            value: (r) => r.filter((x) => x.status === "processed").length,
          },
          {
            id: "rejected",
            label: t("console.commerce.refunds.kpi.rejected"),
            value: (r) => r.filter((x) => x.status === "rejected").length,
          },
        ]}
        label={t("console.commerce.refunds.kpi.label")}
        rows={refunds.rows}
      />
      <ResourceTable
        ariaLabel={t("console.commerce.refunds.title")}
        bulkActions={bulkActions}
        columns={columns}
        csvFilename="refunds"
        empty={{
          title: t("console.commerce.refunds.empty"),
          description: t("console.commerce.refunds.emptyWhy"),
          illustration: "payment",
        }}
        filters={[
          {
            id: "status",
            label: t("console.commerce.refunds.col.status"),
            allLabel: t("console.commerce.refunds.filter.all"),
            options: STATUSES.map((s) => ({
              id: s,
              label:
                s === "pending_approval"
                  ? t("console.commerce.refunds.filter.queue")
                  : L.refundStatus(s),
            })),
            value: status,
            onChange: setStatus,
            match: (r, v) =>
              v === ALL || (v === "pending_approval" ? awaitsDecision(r) : r.status === v),
          },
        ]}
        getRowId={(r) => r.id}
        initialSort={{
          column: "requested",
          direction: status === "pending_approval" ? "ascending" : "descending",
        }}
        resource={refunds}
        rowActions={rowActions}
        searchPlaceholder={t("console.commerce.refunds.search")}
      />
      <NotePrompt
        required
        confirmLabel={t("console.money.refund.markPaidOut")}
        description={
          payingOut
            ? t("console.money.refund.paidOutDescription", {
                amount: formatMoney(payingOut.amount),
                payer: payingOut.payer.name,
                way: t(DESTINATION_KEY[payingOut.destination] ?? "console.money.refund.dest.other"),
              })
            : undefined
        }
        isOpen={payingOut !== null}
        label={t("console.money.refund.paidOutReference")}
        title={t("console.money.refund.paidOutTitle")}
        onOpenChange={(open) => !open && setPayingOut(null)}
        onSubmit={async (reference) => {
          if (!payingOut) return;
          try {
            await markPaidOut.mutateAsync({ refundId: payingOut.id as RefundId, reference });
            notify.success(t("console.money.refund.paidOutToast"));
          } catch (e) {
            toastError(e, t("console.money.refund.paidOutFailed"));
            throw e;
          }
        }}
      />
      <NotePrompt
        required
        confirmLabel={
          declining && declining.length > 1
            ? t("console.commerce.refunds.declinePrompt.confirmMany", { count: declining.length })
            : t("console.commerce.refunds.declinePrompt.confirmOne")
        }
        description={t("console.commerce.refunds.declinePrompt.description")}
        isOpen={declining !== null}
        label={t("console.commerce.refunds.declinePrompt.label")}
        title={t("console.commerce.refunds.declinePrompt.title")}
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
