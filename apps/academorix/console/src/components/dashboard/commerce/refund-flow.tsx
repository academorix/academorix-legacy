import { newIdempotencyKey, type AdminOrderRow } from "@academorix/api";
import { ChoiceCards, notify, Notice, type ChoiceCardOption } from "@/components/platform";
import { useCommerceSettings, useIssueRefund, useOrder } from "@academorix/api/react";
import {
  formatMoney,
  REFUND_REASONS,
  type OrderId,
  type OrderStatus,
  type RefundDestination,
} from "@academorix/domain";
import { ArrowRotateLeft, CircleDollar, CreditCard, Receipt } from "@gravity-ui/icons";
import { useEffect, useMemo, useRef, useState } from "react";

import { useT } from "@/components/i18n/i18n";
import { useAcademyDefaults } from "@/hooks/use-academy-defaults";

import { ConfirmDialog } from "../crud";
import { CreateFlow, defineCreateFlow, type FlowMode } from "../flows";
import { ViewSegment } from "../layout";
import { Bound, money, useCommerceLabels } from "./kit";
import { DESTINATION_KEY, refundDestinationOptions } from "./refund-destinations";
import {
  approvalRoute,
  orderLoaded,
  refundCancelled,
  scopeAmount,
  type RefundScope,
} from "./refund-flow-model";
import { refundConfirmBodyKey } from "./refund-confirm-model";
import { FieldHelp } from "../help/field-help";
import { fieldHelp } from "../help/registry";
import { CheckingLine } from "../ui";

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
  /** Full refunds all that is still refundable; part takes `amountMinor`. */
  scope: RefundScope;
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
  destination,
  set,
}: {
  orderId: string | null;
  current: number | null;
  destination: string | null;
  set: (
    name:
      | "refundableMinor"
      | "currency"
      | "paidCardMinor"
      | "paidDeskMinor"
      | "destination"
      | "amountMinor",
    v: number | string | null,
  ) => void;
}) {
  const t = useT();
  const order = useOrder((orderId as OrderId | null) ?? null);
  const refundable = order.data?.refundable ?? null;
  const card = order.data?.paidByCard.amountMinor ?? null;
  const desk = order.data ? (order.data.paidAtDesk?.amountMinor ?? 0) : null;
  // Another order picked: the last order's figures go at once, so its amount can never be sent
  // for this one (the first mount keeps a preset order's figures).
  const lastOrder = useRef(orderId);
  useEffect(() => {
    if (lastOrder.current === orderId) return;
    lastOrder.current = orderId;
    set("refundableMinor", null);
    set("amountMinor", null);
    set("currency", null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);
  useEffect(() => {
    if (!refundable) return;
    set("refundableMinor", refundable.amountMinor);
    set("currency", refundable.currency);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, refundable?.amountMinor, refundable?.currency]);
  // How it was paid decides where a refund can go (the server refuses a card refund on a
  // desk-paid invoice, review finding 5).
  useEffect(() => {
    set("paidCardMinor", card);
    set("paidDeskMinor", desk);
    // A destination the new order can't take (another order picked) goes back to "the way it
    // was paid", so the server never gets a choice the dialog no longer offers.
    if (destination && !refundDestinationOptions(card, desk).includes(destination as never))
      set("destination", "original");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card, desk]);
  if (!orderId) return null;
  if (order.isError) return <Notice kind="warning">{t("console.money.fu.orderFailed")}</Notice>;
  if (!order.data)
    return <CheckingLine>{t("console.commerce.refunds.flow.checking")}</CheckingLine>;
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

const DESTINATION_ICON = {
  original: ArrowRotateLeft,
  card: CreditCard,
  wallet: CircleDollar,
  cash: CircleDollar,
  bank_transfer: Receipt,
  card_terminal: CreditCard,
} as const;

const DESTINATION_HINT = {
  original: "console.money.r118.dest.original",
  card: "console.money.r118.dest.card",
  wallet: "console.money.r118.dest.wallet",
  cash: "console.money.r118.dest.manual",
  bank_transfer: "console.money.r118.dest.manual",
  card_terminal: "console.money.r118.dest.manual",
} as const;

/** Where the money goes: illustrated cards, only the ways this order can take (the server checks too). */
function DestinationCards({
  values,
  set,
}: {
  values: RefundFlowValues;
  set: (name: "destination", v: string) => void;
}) {
  const t = useT();
  const ids = refundDestinationOptions(values.paidCardMinor, values.paidDeskMinor);
  const options: ChoiceCardOption<string>[] = ids.map((id) => {
    const Icon = DESTINATION_ICON[id];
    return {
      id,
      label: t(DESTINATION_KEY[id]),
      description: t(DESTINATION_HINT[id]),
      preview: (
        <span className="flex h-10 items-center justify-center bg-surface-secondary text-muted">
          <Icon aria-hidden className="size-5" />
        </span>
      ),
    };
  });
  return (
    <div className="space-y-2">
      <p className="flex items-center gap-1 type-small font-medium">
        {t("console.money.r118.destination")}
        <FieldHelp
          help={fieldHelp("refund", "destination")}
          label={t("console.money.r118.destination")}
        />
      </p>
      <ChoiceCards
        ariaLabel={t("console.money.r118.destination")}
        className="grid-cols-2"
        options={options}
        value={values.destination ?? "original"}
        onChange={(v) => set("destination", v)}
      />
    </div>
  );
}

/**
 * Who must approve, from the academy's threshold (the server reads the same number). Said only
 * when the threshold is known; the requester can never approve their own refund.
 */
function ApprovalNote({ amountMinor }: { amountMinor: number | null }) {
  const t = useT();
  const settings = useCommerceSettings();
  const threshold = settings.data?.refundApprovalThreshold ?? null;
  const route = approvalRoute(amountMinor, threshold?.amountMinor ?? null);
  if (route === "unknown" || !threshold) return null;
  const amount = formatMoney(threshold);
  return route === "second" ? (
    <Notice kind="warning">{t("console.money.r118.approve.second", { threshold: amount })}</Notice>
  ) : (
    <Notice kind="info">{t("console.money.r118.approve.direct", { threshold: amount })}</Notice>
  );
}

/** Step 1: what is refundable, full or part, and where it goes. */
function AmountStep({
  values,
  set,
  errors,
  showErrors,
  currency,
}: {
  values: RefundFlowValues;
  set: <K extends keyof RefundFlowValues & string>(name: K, value: RefundFlowValues[K]) => void;
  errors: Readonly<Record<string, string>>;
  showErrors: boolean;
  currency: string;
}) {
  const t = useT();
  const refundable = values.refundableMinor;
  // A full refund always carries what is still refundable (it follows the order once it loads,
  // and refills an amount another step emptied: lead verdict N4).
  useEffect(() => {
    if (values.scope === "full" && refundable !== null && values.amountMinor !== refundable)
      set("amountMinor", refundable);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values.scope, refundable, values.amountMinor]);
  const noRoom = refundable !== null && refundable <= 0;
  return (
    <div className="space-y-4">
      <RefundableNote
        current={values.refundableMinor}
        destination={values.destination}
        orderId={values.orderId}
        set={(n, v) => set(n, v as never)}
      />
      {noRoom ? <Notice kind="warning">{t("console.money.r118.nothingLeft")}</Notice> : null}
      <ViewSegment<RefundScope>
        ariaLabel={t("console.money.r118.scope")}
        options={[
          { id: "full", label: t("console.money.r118.scope.full") },
          { id: "part", label: t("console.money.r118.scope.part") },
        ]}
        size="sm"
        value={values.scope}
        onChange={(next) => {
          set("scope", next);
          set("amountMinor", scopeAmount(next, refundable, null));
        }}
      />
      {values.scope === "full" ? (
        <>
          {refundable !== null ? (
            <p className="type-small text-muted">
              {t("console.money.r118.scope.fullBody", {
                amount: formatMoney({ amountMinor: refundable, currency }),
              })}
            </p>
          ) : null}
          {/* The full amount has no field of its own: its message shows here (N4). */}
          {showErrors && errors.amountMinor ? (
            <p className="type-small text-danger" role="alert">
              {errors.amountMinor}
            </p>
          ) : null}
        </>
      ) : (
        <Bound
          error={showErrors ? errors.amountMinor : undefined}
          field={{
            name: "amountMinor",
            help: fieldHelp("refund", "amount"),
            label: t("console.commerce.refunds.flow.amount"),
            kind: "money",
            currency,
            required: true,
            description:
              refundable !== null
                ? t("console.money.r118.scope.partBody", {
                    amount: formatMoney({ amountMinor: refundable, currency }),
                  })
                : undefined,
          }}
          value={values.amountMinor}
          onChange={(v) => set("amountMinor", typeof v === "number" ? v : null)}
        />
      )}
      <DestinationCards values={values} set={(n, v) => set(n, v)} />
      {values.destination &&
      values.destination !== "card" &&
      values.destination !== "wallet" &&
      values.destination !== "original" ? (
        <p className="type-small text-muted">{t("console.money.refund.manualHint")}</p>
      ) : null}
      <ApprovalNote amountMinor={values.amountMinor} />
    </div>
  );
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
          scope: "full" as const,
          amountMinor: d.presetRefundable?.amountMinor ?? null,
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
            title: t("console.money.r118.step.amount"),
            fields: (d) =>
              d.presetOrderId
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
                  ],
            render: ({ values, set, data, errors, showErrors }) => (
              <AmountStep
                currency={
                  values.currency ??
                  data.orders.find((o) => o.id === values.orderId)?.total.currency ??
                  academyCurrency
                }
                errors={errors}
                set={set}
                showErrors={showErrors}
                values={values}
              />
            ),
            validate: (v) => {
              const e: Record<string, string> = {};
              if (!orderLoaded(v.orderId, v.refundableMinor))
                e.amountMinor = t("console.commerce.refunds.flow.checking");
              else if (v.amountMinor === null || v.amountMinor <= 0)
                e.amountMinor = t("console.commerce.refunds.flow.error.positiveAmount");
              else if (v.refundableMinor !== null && v.amountMinor > v.refundableMinor)
                e.amountMinor = t("console.commerce.refunds.flow.error.atMost", {
                  amount: formatMoney({
                    amountMinor: v.refundableMinor,
                    currency: v.currency ?? academyCurrency,
                  }),
                });
              return e;
            },
            summarize: (v) => [
              {
                label: t("console.money.r118.scope"),
                value:
                  v.scope === "full"
                    ? t("console.money.r118.scope.full")
                    : t("console.money.r118.scope.part"),
              },
              ...(v.amountMinor !== null
                ? [
                    {
                      label: t("console.commerce.refunds.flow.amount"),
                      value: money({
                        amountMinor: v.amountMinor,
                        currency: v.currency ?? academyCurrency,
                      }),
                    },
                  ]
                : []),
              {
                label: t("console.commerce.refunds.flow.destination"),
                value: t(
                  DESTINATION_KEY[(v.destination ?? "original") as keyof typeof DESTINATION_KEY],
                ),
              },
            ],
          },
          {
            id: "reason",
            title: t("console.money.r118.step.reason"),
            fields: () => [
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
                wide: true,
                description: t("console.commerce.refunds.flow.noteHint"),
              },
            ],
            validate: (v) => {
              const e: Record<string, string> = {};
              if (v.note.trim().length < 3) e.note = t("console.commerce.refunds.flow.error.note");
              return e;
            },
          },
        ],
      }),
    [t, L, academyCurrency],
  );
}

/**
 * The money confirmation (ui.md "Confirming": cost money): a dialog naming the amount and the
 * person. It asks after Review, once, when the person presses the last button.
 */
function RefundConfirm({
  ask,
  onAnswer,
}: {
  ask: RefundFlowValues | null;
  onAnswer: (ok: boolean) => void;
}) {
  const t = useT();
  const order = useOrder((ask?.orderId as OrderId | null | undefined) ?? null);
  const settings = useCommerceSettings();
  const person = order.data?.payer.name ?? "";
  const currency = ask?.currency ?? order.data?.currency ?? "";
  const amount = ask?.amountMinor ? formatMoney({ amountMinor: ask.amountMinor, currency }) : "";
  const route = approvalRoute(
    ask?.amountMinor ?? null,
    settings.data?.refundApprovalThreshold?.amountMinor ?? null,
  );
  return (
    <ConfirmDialog
      isOpen={ask !== null}
      spec={{
        title: t("console.money.r118.confirm.title", { amount, person }),
        body: t(refundConfirmBodyKey(route, ask?.destination), { amount, person }),
        confirmLabel: t("console.money.r118.confirm.label", { amount }),
      }}
      onConfirm={() => onAnswer(true)}
      onOpenChange={(open) => {
        if (!open) onAnswer(false);
      }}
    />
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
  const [asking, setAsking] = useState<RefundFlowValues | null>(null);
  const waiting = useRef<((ok: boolean) => void) | null>(null);
  const answer = (ok: boolean) => {
    const resolve = waiting.current;
    waiting.current = null;
    setAsking(null);
    resolve?.(ok);
  };
  return (
    <>
      <CreateFlow
        data={orders ? { orders, presetOrderId, presetRefundable } : undefined}
        flow={refundFlow}
        mode={mode}
        onSubmit={async (v) => {
          const ok = await new Promise<boolean>((resolve) => {
            waiting.current = resolve;
            setAsking(v);
          });
          // Nothing is sent unless the dialog was confirmed (the flow shows this sentence).
          if (!ok) throw refundCancelled(t("console.money.r118.confirm.cancelled"));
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
              description: t("console.money.refund.toast.payoutDueBody", {
                amount: money(r.amount),
              }),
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
                ? t("console.commerce.refunds.flow.toast.creditNote", {
                    number: r.creditNote.number,
                  })
                : undefined,
            });
          return mode?.kind === "stacked" ? undefined : { to: "/commerce/refunds" };
        }}
      />
      <RefundConfirm ask={asking} onAnswer={answer} />
    </>
  );
}
