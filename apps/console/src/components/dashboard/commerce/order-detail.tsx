import type { OrderView } from "@academorix/api";
import { useAdminOrders, useOrder, useTransitionOrders } from "@academorix/api/react";
import type { OrderId, OrderStatus } from "@academorix/domain";
import { ArrowUturnCcwLeft, CircleCheck, CircleDashed, Clock } from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import { clsx } from "clsx";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { ActivityPanel } from "@/components/platform/records/activity-panel";
import { DisplayId } from "@/components/platform/records/display-id";

import { useT } from "@/lib/i18n";

import {
  DrawerFacts,
  DrawerSection,
  ResourceDrawer,
  RouteDrawer,
  useStackedOverlay,
  type DrawerAction,
} from "../drawer";
import { formatDate } from "../format";
import { ErrorNote, DetailSkeleton } from "../ui";
import {
  formatDateTime,
  money,
  MoneyText,
  ORDER_STATUS,
  OrderStatusPill,
  RefundStatusPill,
  useCommerceLabels,
  useCommerceToasts,
} from "./kit";
import { IssueRefundFlow } from "./refund-flow";
import { TakePaymentSheet } from "./take-payment";

/*
 * /orders/:id — the order drawer (lg): timeline, lines, totals, invoice, issuer,
 * refunds (with credit notes), returns and cases. Footer: the manual transitions the
 * server says this user may trigger now (`can.transitions`), and "Issue refund", which
 * stacks the refund flow over the drawer (`can.issueRefund`).
 */

const REFUND_STACK = "order-issue-refund";

/** Catalog keys for the manual transition buttons (others use the status word). */
const TRANSITION_KEY: Partial<Record<OrderStatus, string>> = {
  pending_payment: "issueInvoice",
  fulfilled: "markFulfilled",
  completed: "complete",
  cancelled: "cancelOrder",
};

export function OrderDetailRoute() {
  const t = useT();
  const { id } = useParams();
  return (
    <RouteDrawer ariaLabel={t("console.commerce.orders.detail.order")} size="lg">
      <OrderDetail id={id as OrderId | undefined} />
    </RouteDrawer>
  );
}

function OrderDetail({ id }: { id: OrderId | undefined }) {
  const t = useT();
  const L = useCommerceLabels();
  const { runBulk } = useCommerceToasts();
  const q = useOrder(id ?? null);
  const all = useAdminOrders();
  const stack = useStackedOverlay();
  const transition = useTransitionOrders();
  const [paying, setPaying] = useState(false);

  if (q.isError)
    return (
      <ResourceDrawer
        cancelLabel={t("console.commerce.orders.detail.close")}
        title={t("console.commerce.orders.detail.order")}
      >
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </ResourceDrawer>
    );
  if (!q.data)
    return (
      <ResourceDrawer
        cancelLabel={t("console.commerce.orders.detail.close")}
        title={t("console.commerce.orders.detail.order")}
      >
        <DetailSkeleton label={t("console.commerce.orders.detail.loading")} rows={8} />
      </ResourceDrawer>
    );

  const o = q.data;
  const secondary: DrawerAction[] = o.can.transitions.map((to) => ({
    label: TRANSITION_KEY[to]
      ? t.dynamic(
          `console.commerce.orders.detail.transition.${TRANSITION_KEY[to]}`,
          L.orderStatus(to),
        )
      : L.orderStatus(to),
    variant: to === "cancelled" ? "danger-soft" : "secondary",
    isPending: transition.isPending && transition.variables?.to === to,
    onPress: () =>
      void runBulk(
        () => transition.mutateAsync({ orderIds: [o.id], to }),
        `order.${to}`,
        ORDER_STATUS[to].label.toLowerCase(),
      ),
  }));

  return (
    <>
      <ResourceDrawer
        cancelLabel={t("console.commerce.orders.detail.close")}
        meta={
          <>
            <DisplayId publicId={o.id} />
            <OrderStatusPill status={o.status} />
            {[...new Set(o.lines.map((l) => l.kind))].map((k) => (
              <Chip key={k} size="sm" variant="soft">
                <Chip.Label>{L.orderKind(k)}</Chip.Label>
              </Chip>
            ))}
          </>
        }
        primary={
          o.can.takePayment
            ? {
                label: t("console.commerce.orders.detail.takePayment"),
                onPress: () => setPaying(true),
              }
            : o.can.issueRefund
              ? {
                  label: t("console.commerce.orders.detail.issueRefund"),
                  icon: <ArrowUturnCcwLeft aria-hidden className="size-4 rtl:-scale-x-100" />,
                  onPress: () => stack.setIsOpen(REFUND_STACK, true),
                }
              : undefined
        }
        secondary={secondary}
        subtitle={`${o.payer.name} · ${o.payer.email}`}
        title={t("console.commerce.orders.detail.title", { number: o.number })}
      >
        <div className="space-y-6">
          <Timeline order={o} />
          <DrawerSection title={t("console.commerce.orders.detail.items")}>
            <LinesTable order={o} />
          </DrawerSection>
          <DrawerSection title={t("console.commerce.orders.detail.payment")}>
            <DrawerFacts
              items={[
                { label: t("console.commerce.orders.detail.total"), value: money(o.total) },
                {
                  label: t("console.commerce.orders.detail.paidFromWallet"),
                  value: money(o.paidFromWallet),
                },
                {
                  label: t("console.commerce.orders.detail.paidByCard"),
                  value: money(o.paidByCard),
                },
                ...(o.paidAtDesk
                  ? [
                      {
                        label: t("console.commerce.orders.detail.paidAtDesk"),
                        value: money(o.paidAtDesk),
                      },
                    ]
                  : []),
                { label: t("console.commerce.orders.detail.refunded"), value: money(o.refunded) },
                {
                  label: t("console.commerce.orders.detail.refundable"),
                  value: money(o.refundable),
                },
                { label: t("console.commerce.orders.detail.promoCode"), value: o.promoCode ?? "—" },
              ]}
            />
          </DrawerSection>
          <DrawerSection title={t("console.commerce.orders.detail.invoice")}>
            {o.invoice ? (
              <DrawerFacts
                items={[
                  {
                    label: t("console.commerce.orders.detail.number"),
                    value: <span className="type-data">{o.invoice.number}</span>,
                  },
                  {
                    label: t("console.commerce.orders.detail.status"),
                    value: t.dynamic(
                      `console.commerce.orders.detail.invoiceStatus.${o.invoice.status.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase())}`,
                      o.invoice.status.replace(/_/g, " "),
                    ),
                  },
                  {
                    label: t("console.commerce.orders.detail.amountDue"),
                    value: money(o.invoice.amountDue),
                  },
                  {
                    label: t("console.commerce.orders.detail.due"),
                    value: formatDate(o.invoice.dueOn),
                  },
                ]}
              />
            ) : (
              <p className="type-small text-muted">
                {t("console.commerce.orders.detail.noInvoice")}
              </p>
            )}
          </DrawerSection>
          <DrawerSection title={t("console.commerce.orders.detail.issuedBy")}>
            {o.issuer ? (
              <div className="space-y-2">
                <DrawerFacts
                  items={[
                    {
                      label: t("console.commerce.orders.detail.legalEntity"),
                      value: o.issuer.legalName,
                    },
                    {
                      label: t("console.commerce.orders.detail.tax"),
                      value: `${o.issuer.regime.name} · ${(o.issuer.regime.rateBps / 100).toString()}%`,
                    },
                    {
                      label: o.issuer.regime.taxNumberLabel,
                      value: <span className="type-data">{o.issuer.vatNumberMasked || "—"}</span>,
                    },
                    {
                      label: t("console.commerce.orders.detail.inheritedFrom"),
                      value:
                        o.issuer.inheritedFrom ?? t("console.commerce.orders.detail.ownEntity"),
                    },
                  ]}
                />
                {o.issuer.missing.length ? (
                  <p
                    className="type-small rounded-md bg-warning-soft px-3 py-2 text-warning-soft-foreground"
                    role="note"
                  >
                    {t("console.commerce.orders.detail.missing", {
                      fields: o.issuer.missing.join(", "),
                    })}
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="type-small text-muted">
                {t("console.commerce.orders.detail.noIssuer")}
              </p>
            )}
          </DrawerSection>
          <DrawerSection
            title={t("console.commerce.orders.detail.refunds", { count: o.refunds.length })}
          >
            {o.refunds.length ? (
              <ul className="divide-y divide-separator rounded-md border border-separator">
                {o.refunds.map((r) => (
                  <li
                    key={r.id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm"
                  >
                    <span className="type-data font-semibold">{money(r.amount)}</span>
                    <RefundStatusPill status={r.status} />
                    <span className="text-muted">
                      {r.destination === "wallet"
                        ? t("console.commerce.orders.detail.toWallet")
                        : t("console.commerce.orders.detail.toCard")}{" "}
                      · {L.refundReason(r.reason)}
                    </span>
                    {r.creditNote ? (
                      <span className="type-small ms-auto text-muted">
                        {t("console.commerce.orders.detail.creditNote")}{" "}
                        <span className="type-data">{r.creditNote.number}</span>
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="type-small text-muted">
                {t("console.commerce.orders.detail.noRefunds")}
              </p>
            )}
          </DrawerSection>
          <DrawerSection
            title={t("console.commerce.orders.detail.returns", { count: o.returns.length })}
          >
            {o.returns.length ? (
              <ul className="divide-y divide-separator rounded-md border border-separator">
                {o.returns.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-x-3 px-3 py-2 text-sm">
                    <span className="font-medium">
                      {r.itemName} × {r.quantity}
                    </span>
                    <span className="text-muted">{L.returnStatus(r.status)}</span>
                    <span className="type-small ms-auto text-muted">
                      {r.resolution === "exchange"
                        ? r.exchangeVariant
                          ? t("console.commerce.orders.detail.exchangeTo", {
                              variant: r.exchangeVariant,
                            })
                          : t("console.commerce.orders.detail.exchange")
                        : t("console.commerce.orders.detail.refund")}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="type-small text-muted">
                {t("console.commerce.orders.detail.noReturns")}
              </p>
            )}
          </DrawerSection>
          <DrawerSection
            title={t("console.commerce.orders.detail.cases", { count: o.cases.length })}
          >
            {o.cases.length ? (
              <ul className="divide-y divide-separator rounded-md border border-separator">
                {o.cases.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <Link
                      className="font-medium underline-offset-2 hover:underline"
                      to={`/cases/${c.id}`}
                    >
                      {c.number} · {c.subject}
                    </Link>
                    <span className="ms-auto text-muted">{L.caseStatus(c.status)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="type-small text-muted">{t("console.commerce.orders.detail.noCases")}</p>
            )}
          </DrawerSection>
          {/* Activity (spec 056 §14): comments + the order's history in one timeline. */}
          <DrawerSection title={t("console.activity.title")}>
            <ActivityPanel history="order" id={o.id} type="order" />
          </DrawerSection>
        </div>
      </ResourceDrawer>
      {o.can.takePayment ? (
        <TakePaymentSheet isOpen={paying} order={o} onOpenChange={setPaying} />
      ) : null}
      {o.can.issueRefund ? (
        <IssueRefundFlow
          mode={{ kind: "stacked", id: REFUND_STACK }}
          orders={all.data}
          presetOrderId={o.id}
          presetRefundable={o.refundable}
        />
      ) : null}
    </>
  );
}

function Timeline({ order }: { order: OrderView }) {
  const t = useT();
  const L = useCommerceLabels();
  return (
    <ol
      aria-label={t("console.commerce.orders.detail.timeline")}
      className="flex flex-wrap gap-x-2 gap-y-3"
    >
      {order.timeline.map((s, i) => {
        const Icon =
          s.state === "done" ? CircleCheck : s.state === "current" ? Clock : CircleDashed;
        return (
          <li
            key={`${s.status}-${i}`}
            aria-current={s.state === "current" ? "step" : undefined}
            className={clsx(
              "flex min-w-[120px] flex-1 items-start gap-2 rounded-md border px-3 py-2",
              s.state === "current" ? "border-accent bg-accent-soft" : "border-separator",
              s.state === "skipped" && "opacity-60",
            )}
          >
            <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0">
              <span className="block text-sm font-medium">{L.orderStatus(s.status)}</span>
              <span className="type-small block text-muted">
                {s.at
                  ? formatDateTime(s.at)
                  : s.state === "skipped"
                    ? t("console.commerce.orders.detail.skipped")
                    : s.state === "current"
                      ? t("console.commerce.orders.detail.now")
                      : t("console.commerce.orders.detail.upcoming")}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function LinesTable({ order }: { order: OrderView }) {
  const t = useT();
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] text-sm">
        <caption className="sr-only">{t("console.commerce.orders.detail.lines")}</caption>
        <thead>
          <tr className="type-label text-muted">
            <th className="py-1 text-start font-semibold" scope="col">
              {t("console.commerce.orders.detail.item")}
            </th>
            <th className="py-1 text-end font-semibold" scope="col">
              {t("console.commerce.orders.detail.qty")}
            </th>
            <th className="py-1 text-end font-semibold" scope="col">
              {t("console.commerce.orders.detail.unit")}
            </th>
            <th className="py-1 text-end font-semibold" scope="col">
              {t("console.commerce.orders.detail.discount")}
            </th>
            <th className="py-1 text-end font-semibold" scope="col">
              {t("console.commerce.orders.detail.vat")}
            </th>
            <th className="py-1 text-end font-semibold" scope="col">
              {t("console.commerce.orders.detail.total")}
            </th>
          </tr>
        </thead>
        <tbody>
          {order.lines.map((l) => (
            <tr key={l.id} className="border-t border-separator align-top">
              <th className="py-1.5 pe-2 text-start font-normal" scope="row">
                <span className="block">{l.description}</span>
                <span className="type-small block text-muted">
                  {[
                    l.athleteName,
                    l.variant
                      ? t("console.commerce.orders.detail.size", { size: l.variant })
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </th>
              <td className="type-data py-1.5 text-end">{l.quantity}</td>
              <td className="py-1.5 text-end">
                <MoneyText value={l.unit} />
              </td>
              <td className="py-1.5 text-end">
                <MoneyText dashZero value={l.discount} />
              </td>
              <td className="py-1.5 text-end">
                <MoneyText value={l.tax} />
              </td>
              <td className="py-1.5 text-end font-medium">
                <MoneyText value={l.total} />
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className="type-data">
          <tr className="border-t border-separator text-muted">
            <th className="py-1 text-start font-normal" colSpan={5} scope="row">
              {t("console.commerce.orders.detail.subtotal")}
            </th>
            <td className="py-1 text-end">{money(order.subtotal)}</td>
          </tr>
          {order.discount.amountMinor ? (
            <tr className="text-muted">
              <th className="py-1 text-start font-normal" colSpan={5} scope="row">
                {t("console.commerce.orders.detail.discount")}
              </th>
              <td className="py-1 text-end">−{money(order.discount)}</td>
            </tr>
          ) : null}
          <tr className="text-muted">
            <th className="py-1 text-start font-normal" colSpan={5} scope="row">
              {t("console.commerce.orders.detail.vat")}
            </th>
            <td className="py-1 text-end">{money(order.tax)}</td>
          </tr>
          <tr className="border-t border-separator font-semibold">
            <th className="py-1 text-start" colSpan={5} scope="row">
              {t("console.commerce.orders.detail.total")}
            </th>
            <td className="py-1 text-end">{money(order.total)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
