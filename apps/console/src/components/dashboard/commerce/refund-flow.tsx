import { newIdempotencyKey, type AdminOrderRow } from "@academorix/api";
import { useIssueRefund, useOrder } from "@academorix/api/react";
import { formatMoney, REFUND_REASONS, type OrderId, type OrderStatus } from "@academorix/domain";
import { toast } from "@heroui/react";
import { useEffect } from "react";

import { CreateFlow, defineCreateFlow, type FlowMode } from "../flows";
import { money } from "./kit";

/*
 * Issue refund — a drawer-tier CreateFlow with a Review step (it moves money). Used at
 * /refunds/new (order picker) and stacked over an order's detail drawer (order preset).
 * The amount is entered in major units and stored as integer minor units; the server
 * still checks it against what's refundable and routes it to approval over the
 * threshold.
 */

export interface RefundFlowValues {
  [k: string]: unknown;
  orderId: string | null;
  amountMinor: number | null;
  destination: string | null;
  reason: string | null;
  note: string;
  /** Filled from the order detail (what's still refundable). */
  refundableMinor: number | null;
  currency: string | null;
  idempotencyKey: string;
}

export interface RefundFlowData {
  orders: readonly AdminOrderRow[];
  presetOrderId: string | null;
  /** From the order detail when the order is preset (keeps the flow clean on open). */
  presetRefundable: { amountMinor: number; currency: string } | null;
}

const REFUNDABLE: ReadonlySet<OrderStatus> = new Set([
  "paid",
  "fulfilled",
  "completed",
  "partially_refunded",
]);

export const refundableOrders = (rows: readonly AdminOrderRow[]) =>
  rows.filter((o) => REFUNDABLE.has(o.status));

/** Reads the chosen order and writes what's refundable into the flow values. */
function RefundableNote({
  orderId,
  current,
  set,
}: {
  orderId: string | null;
  current: number | null;
  set: (name: "refundableMinor" | "currency", v: number | string | null) => void;
}) {
  const order = useOrder((orderId as OrderId | null) ?? null);
  const refundable = order.data?.refundable ?? null;
  useEffect(() => {
    if (!refundable || refundable.amountMinor === current) return;
    set("refundableMinor", refundable.amountMinor);
    set("currency", refundable.currency);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refundable?.amountMinor, refundable?.currency]);
  if (!orderId) return null;
  if (!order.data)
    return <p className="type-small text-muted">Checking what can still be refunded…</p>;
  return (
    <p className="type-small rounded-md bg-surface-secondary px-3 py-2">
      Paid on this order:{" "}
      <span className="type-data">
        {money({
          amountMinor: order.data.paidByCard.amountMinor + order.data.paidFromWallet.amountMinor,
          currency: order.data.currency,
        })}
      </span>
      {" · "}still refundable:{" "}
      <span className="type-data font-semibold">{money(order.data.refundable)}</span>
      {order.data.refunds.some((r) => r.status === "pending_approval")
        ? " (pending requests already count against it)"
        : ""}
    </p>
  );
}

export const refundFlow = defineCreateFlow<RefundFlowValues, RefundFlowData>({
  id: "commerce.refund",
  resource: "commerce-refunds",
  tier: "drawer",
  module: "M6",
  title: "Issue refund",
  description:
    "Refund to the card or to the family's wallet. Over the threshold it waits for a second approver.",
  submitLabel: "Issue refund",
  review: true,
  draft: false,
  initialValues: (d) => ({
    orderId: d.presetOrderId,
    amountMinor: null,
    destination: "card",
    reason: null,
    note: "",
    refundableMinor: d.presetRefundable?.amountMinor ?? null,
    currency:
      d.presetRefundable?.currency ??
      d.orders.find((o) => o.id === d.presetOrderId)?.total.currency ??
      null,
    idempotencyKey: newIdempotencyKey(),
  }),
  steps: [
    {
      id: "refund",
      title: "Refund",
      fields: (d, v) => {
        const currency =
          v.currency ?? d.orders.find((o) => o.id === v.orderId)?.total.currency ?? "AED";
        return [
          ...(d.presetOrderId
            ? []
            : [
                {
                  name: "orderId",
                  label: "Order",
                  kind: "select" as const,
                  required: true,
                  wide: true,
                  options: refundableOrders(d.orders).map((o) => ({
                    id: o.id,
                    label: `${o.number} · ${o.payer.name} · ${formatMoney(o.total)}`,
                  })),
                },
              ]),
          {
            name: "amountMinor",
            label: "Amount",
            kind: "money" as const,
            currency,
            required: true,
          },
          {
            name: "destination",
            label: "Refund to",
            kind: "select" as const,
            required: true,
            options: [
              { id: "card", label: "Original card" },
              { id: "wallet", label: "Family wallet (credit)" },
            ],
          },
          {
            name: "reason",
            label: "Reason",
            kind: "select" as const,
            required: true,
            wide: true,
            options: REFUND_REASONS.map((r) => ({ id: r.code, label: r.label })),
          },
          {
            name: "note",
            label: "Note",
            kind: "textarea" as const,
            required: true,
            description: "Goes on the refund record and the credit note.",
          },
        ];
      },
      render: ({ values, set }) => (
        <RefundableNote
          current={values.refundableMinor}
          orderId={values.orderId}
          set={(n, v) => set(n, v as never)}
        />
      ),
      validate: (v) => {
        const e: Record<string, string> = {};
        if (v.amountMinor !== null && v.amountMinor <= 0)
          e.amountMinor = "Enter a positive amount.";
        if (
          v.amountMinor !== null &&
          v.refundableMinor !== null &&
          v.amountMinor > v.refundableMinor
        )
          e.amountMinor = `At most ${formatMoney({ amountMinor: v.refundableMinor, currency: v.currency ?? "AED" })} can still be refunded.`;
        if (v.note.trim().length < 3) e.note = "Add a short note.";
        return e;
      },
      summarize: (v) =>
        v.refundableMinor !== null
          ? [
              {
                label: "Still refundable",
                value: money({ amountMinor: v.refundableMinor, currency: v.currency ?? "AED" }),
              },
            ]
          : [],
    },
  ],
});

/** Mount the flow (route or stacked). */
export function IssueRefundFlow({
  orders,
  presetOrderId = null,
  presetRefundable = null,
  mode,
}: {
  orders: readonly AdminOrderRow[] | undefined;
  presetOrderId?: string | null;
  presetRefundable?: { amountMinor: number; currency: string } | null;
  mode?: FlowMode;
}) {
  const issue = useIssueRefund();
  return (
    <CreateFlow
      data={orders ? { orders, presetOrderId, presetRefundable } : undefined}
      flow={refundFlow}
      mode={mode}
      onSubmit={async (v) => {
        const r = await issue.mutateAsync({
          orderId: v.orderId as OrderId,
          amountMinor: v.amountMinor!,
          destination: v.destination as "card" | "wallet",
          reason: v.reason as (typeof REFUND_REASONS)[number]["code"],
          note: v.note.trim(),
          idempotencyKey: v.idempotencyKey,
        });
        if (r.status === "pending_approval")
          toast.success("Refund requested", {
            description: `${money(r.amount)} is waiting for a second approver.`,
          });
        else
          toast.success("Refund processed", {
            description: r.creditNote ? `Credit note ${r.creditNote.number} issued.` : undefined,
          });
        return mode?.kind === "stacked" ? undefined : { to: "/refunds" };
      }}
    />
  );
}
