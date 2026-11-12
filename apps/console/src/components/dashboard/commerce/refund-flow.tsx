import { newIdempotencyKey, type AdminOrderRow } from "@academorix/api";
import { notify, Notice } from "@/components/platform";
import { useIssueRefund, useOrder } from "@academorix/api/react";
import {
  formatMoney,
  REFUND_REASONS,
  type OrderId,
  type OrderStatus,
  type RefundDestination,
} from "@academorix/domain";
import { useEffect, useMemo } from "react";

import { useT } from "@/lib/i18n";
import { useAcademyDefaults } from "@/lib/use-academy-defaults";

import { CreateFlow, defineCreateFlow, type FlowMode } from "../flows";
import { money, useCommerceLabels } from "./kit";
import { fieldHelp } from "../help/registry";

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
  /** Filled from the order detail: what was taken by card and at the desk (cash / transfer / terminal). */
  paidCardMinor: number | null;
  paidDeskMinor: number | null;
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
  set: (
    name: "refundableMinor" | "currency" | "paidCardMinor" | "paidDeskMinor",
    v: number | string | null,
  ) => void;
}) {
  const t = useT();
  const order = useOrder((orderId as OrderId | null) ?? null);
  const refundable = order.data?.refundable ?? null;
  const card = order.data?.paidByCard.amountMinor ?? null;
  const desk = order.data ? (order.data.paidAtDesk?.amountMinor ?? 0) : null;
  useEffect(() => {
    if (!refundable || refundable.amountMinor === current) return;
    set("refundableMinor", refundable.amountMinor);
    set("currency", refundable.currency);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refundable?.amountMinor, refundable?.currency]);
  // How it was paid decides where a refund can go (the server refuses a card refund on a
  // desk-paid invoice, review finding 5).
  useEffect(() => {
    set("paidCardMinor", card);
    set("paidDeskMinor", desk);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card, desk]);
  if (!orderId) return null;
  if (!order.data)
    return <p className="type-small text-muted">{t("console.commerce.refunds.flow.checking")}</p>;
  return (
    <Notice kind="info">
      {t("console.commerce.refunds.flow.paidOnOrder")}{" "}
      <span className="type-data">
        {money({
          amountMinor:
            order.data.paidByCard.amountMinor +
            order.data.paidFromWallet.amountMinor +
            (order.data.paidAtDesk?.amountMinor ?? 0),
          currency: order.data.currency,
        })}
      </span>
      {" · "}
      {t("console.commerce.refunds.flow.stillRefundableInline")}{" "}
      <span className="type-data font-semibold">{money(order.data.refundable)}</span>
      {order.data.refunds.some((r) => r.status === "pending_approval")
        ? ` ${t("console.commerce.refunds.flow.pendingCount")}`
        : ""}
    </Notice>
  );
}

const DESTINATION_KEY = {
  original: "console.money.refund.dest.original",
  card: "console.commerce.refunds.flow.card",
  wallet: "console.commerce.refunds.flow.wallet",
  cash: "console.money.refund.dest.cash",
  bank_transfer: "console.money.refund.dest.bankTransfer",
  card_terminal: "console.money.refund.dest.cardTerminal",
} as const;

/**
 * The destinations to offer for an order, from how it was paid: card only when a card payment
 * exists, the desk channels (cash, bank transfer, terminal: paid out by hand) only when something
 * was taken at the desk, wallet credit always. Unknown (still loading) offers the safe two. The
 * server still checks the amount against each channel.
 */
export function refundDestinationOptions(
  paidCardMinor: number | null,
  paidDeskMinor: number | null,
): (keyof typeof DESTINATION_KEY)[] {
  const out: (keyof typeof DESTINATION_KEY)[] = ["original"];
  if (paidCardMinor !== null && paidCardMinor > 0) out.push("card");
  if (paidDeskMinor !== null && paidDeskMinor > 0)
    out.push("cash", "bank_transfer", "card_terminal");
  out.push("wallet");
  return out;
}

function useRefundFlow() {
  const t = useT();
  const L = useCommerceLabels();
  const { currency: academyCurrency } = useAcademyDefaults();
  return useMemo(
    () =>
      defineCreateFlow<RefundFlowValues, RefundFlowData>({
        id: "commerce.refund",
        resource: "commerce-refunds",
        tier: "drawer",
        module: "M6",
        title: t("console.commerce.refunds.flow.title"),
        description: t("console.commerce.refunds.flow.description"),
        submitLabel: t("console.commerce.refunds.flow.title"),
        review: true,
        draft: false,
        initialValues: (d) => ({
          orderId: d.presetOrderId,
          amountMinor: null,
          // The way it was paid (the server picks the channel that covers it, else wallet credit).
          destination: "original",
          reason: null,
          note: "",
          refundableMinor: d.presetRefundable?.amountMinor ?? null,
          paidCardMinor: null,
          paidDeskMinor: null,
          currency:
            d.presetRefundable?.currency ??
            d.orders.find((o) => o.id === d.presetOrderId)?.total.currency ??
            null,
          idempotencyKey: newIdempotencyKey(),
        }),
        steps: [
          {
            id: "refund",
            title: t("console.commerce.refunds.flow.step"),
            fields: (d, v) => {
              const currency =
                v.currency ??
                d.orders.find((o) => o.id === v.orderId)?.total.currency ??
                academyCurrency;
              return [
                ...(d.presetOrderId
                  ? []
                  : [
                      {
                        name: "orderId",
                        label: t("console.commerce.refunds.flow.order"),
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
                  help: fieldHelp("refund", "amount"),
                  label: t("console.commerce.refunds.flow.amount"),
                  kind: "money" as const,
                  currency,
                  required: true,
                },
                {
                  name: "destination",
                  help: fieldHelp("refund", "destination"),
                  label: t("console.commerce.refunds.flow.destination"),
                  kind: "select" as const,
                  required: true,
                  options: refundDestinationOptions(v.paidCardMinor, v.paidDeskMinor).map((id) => ({
                    id,
                    label: t(DESTINATION_KEY[id]),
                  })),
                  description:
                    v.destination &&
                    v.destination !== "card" &&
                    v.destination !== "wallet" &&
                    v.destination !== "original"
                      ? t("console.money.refund.manualHint")
                      : undefined,
                },
                {
                  name: "reason",
                  help: fieldHelp("refund", "reason"),
                  label: t("console.commerce.refunds.flow.reason"),
                  kind: "select" as const,
                  required: true,
                  wide: true,
                  options: REFUND_REASONS.map((r) => ({
                    id: r.code,
                    label: L.refundReason(r.code),
                  })),
                },
                {
                  name: "note",
                  label: t("console.commerce.refunds.flow.note"),
                  kind: "textarea" as const,
                  required: true,
                  description: t("console.commerce.refunds.flow.noteHint"),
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
                e.amountMinor = t("console.commerce.refunds.flow.error.positiveAmount");
              if (
                v.amountMinor !== null &&
                v.refundableMinor !== null &&
                v.amountMinor > v.refundableMinor
              )
                e.amountMinor = t("console.commerce.refunds.flow.error.atMost", {
                  amount: formatMoney({
                    amountMinor: v.refundableMinor,
                    currency: v.currency ?? academyCurrency,
                  }),
                });
              if (v.note.trim().length < 3) e.note = t("console.commerce.refunds.flow.error.note");
              return e;
            },
            summarize: (v) =>
              v.refundableMinor !== null
                ? [
                    {
                      label: t("console.commerce.refunds.flow.stillRefundable"),
                      value: money({
                        amountMinor: v.refundableMinor,
                        currency: v.currency ?? academyCurrency,
                      }),
                    },
                  ]
                : [],
          },
        ],
      }),
    [t, L, academyCurrency],
  );
}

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
  const t = useT();
  const refundFlow = useRefundFlow();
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
          destination: v.destination as RefundDestination | "original",
          reason: v.reason as (typeof REFUND_REASONS)[number]["code"],
          note: v.note.trim(),
          idempotencyKey: v.idempotencyKey,
        });
        if (r.payout?.status === "pending")
          notify.success(t("console.money.refund.toast.payoutDue"), {
            description: t("console.money.refund.toast.payoutDueBody", { amount: money(r.amount) }),
          });
        else if (r.status === "pending_approval")
          notify.success(t("console.commerce.refunds.flow.toast.requested"), {
            description: t("console.commerce.refunds.flow.toast.requestedDescription", {
              amount: money(r.amount),
            }),
          });
        else
          notify.success(t("console.commerce.refunds.flow.toast.processed"), {
            description: r.creditNote
              ? t("console.commerce.refunds.flow.toast.creditNote", { number: r.creditNote.number })
              : undefined,
          });
        return mode?.kind === "stacked" ? undefined : { to: "/commerce/refunds" };
      }}
    />
  );
}
