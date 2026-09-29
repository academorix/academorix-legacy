import type { OrderView } from "@academorix/api";
import { useAdminOrders, useOrder, useTransitionOrders } from "@academorix/api/react";
import { REFUND_REASONS, type OrderId, type OrderStatus } from "@academorix/domain";
import { ArrowUturnCcwLeft, CircleCheck, CircleDashed, Clock } from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import { clsx } from "clsx";
import { useState } from "react";
import { Link, useParams } from "react-router";

import {
  DrawerFacts,
  DrawerSection,
  ResourceDrawer,
  RouteDrawer,
  useStackedOverlay,
  type DrawerAction,
} from "../drawer";
import { HistoryTab } from "../audit";
import { formatDate } from "../format";
import { ErrorNote, RowsSkeleton } from "../ui";
import {
  CASE_STATUS,
  formatDateTime,
  money,
  MoneyText,
  ORDER_KIND_LABEL,
  ORDER_STATUS,
  OrderStatusPill,
  RefundStatusPill,
  RETURN_STATUS,
  runBulk,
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
const reasonLabel = (code: string) => REFUND_REASONS.find((r) => r.code === code)?.label ?? code;

const TRANSITION_LABEL: Partial<Record<OrderStatus, string>> = {
  pending_payment: "Issue invoice",
  fulfilled: "Mark fulfilled",
  completed: "Complete",
  cancelled: "Cancel order",
};

export function OrderDetailRoute() {
  const { id } = useParams();
  return (
    <RouteDrawer ariaLabel="Order" size="lg">
      <OrderDetail id={id as OrderId | undefined} />
    </RouteDrawer>
  );
}

function OrderDetail({ id }: { id: OrderId | undefined }) {
  const q = useOrder(id ?? null);
  const all = useAdminOrders();
  const stack = useStackedOverlay();
  const transition = useTransitionOrders();
  const [paying, setPaying] = useState(false);

  if (q.isError)
    return (
      <ResourceDrawer cancelLabel="Close" title="Order">
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </ResourceDrawer>
    );
  if (!q.data)
    return (
      <ResourceDrawer cancelLabel="Close" title="Order">
        <RowsSkeleton label="Loading order" rows={8} />
      </ResourceDrawer>
    );

  const o = q.data;
  const secondary: DrawerAction[] = o.can.transitions.map((to) => ({
    label: TRANSITION_LABEL[to] ?? ORDER_STATUS[to].label,
    variant: to === "cancelled" ? "danger-soft" : "secondary",
    isPending: transition.isPending && transition.variables?.to === to,
    onPress: () =>
      void runBulk(
        () => transition.mutateAsync({ orderIds: [o.id], to }),
        ORDER_STATUS[to].label.toLowerCase(),
      ),
  }));

  return (
    <>
      <ResourceDrawer
        cancelLabel="Close"
        meta={
          <>
            <OrderStatusPill status={o.status} />
            {[...new Set(o.lines.map((l) => l.kind))].map((k) => (
              <Chip key={k} size="sm" variant="soft">
                <Chip.Label>{ORDER_KIND_LABEL[k]}</Chip.Label>
              </Chip>
            ))}
          </>
        }
        primary={
          o.can.takePayment
            ? { label: "Take payment", onPress: () => setPaying(true) }
            : o.can.issueRefund
              ? {
                  label: "Issue refund",
                  icon: <ArrowUturnCcwLeft aria-hidden className="size-4 rtl:-scale-x-100" />,
                  onPress: () => stack.setIsOpen(REFUND_STACK, true),
                }
              : undefined
        }
        secondary={secondary}
        subtitle={`${o.payer.name} · ${o.payer.email}`}
        title={`Order ${o.number}`}
      >
        <div className="space-y-6">
          <Timeline order={o} />
          <DrawerSection title="Items">
            <LinesTable order={o} />
          </DrawerSection>
          <DrawerSection title="Payment">
            <DrawerFacts
              items={[
                { label: "Total", value: money(o.total) },
                { label: "Paid from wallet", value: money(o.paidFromWallet) },
                { label: "Paid by card", value: money(o.paidByCard) },
                ...(o.paidAtDesk
                  ? [{ label: "Paid at reception", value: money(o.paidAtDesk) }]
                  : []),
                { label: "Refunded", value: money(o.refunded) },
                { label: "Still refundable", value: money(o.refundable) },
                { label: "Promo code", value: o.promoCode ?? "—" },
              ]}
            />
          </DrawerSection>
          <DrawerSection title="Invoice">
            {o.invoice ? (
              <DrawerFacts
                items={[
                  { label: "Number", value: <span className="type-data">{o.invoice.number}</span> },
                  { label: "Status", value: o.invoice.status.replace(/_/g, " ") },
                  { label: "Amount due", value: money(o.invoice.amountDue) },
                  { label: "Due", value: formatDate(o.invoice.dueOn) },
                ]}
              />
            ) : (
              <p className="type-small text-muted">
                No invoice yet — a draft order issues its invoice when submitted.
              </p>
            )}
          </DrawerSection>
          <DrawerSection title="Issued by">
            {o.issuer ? (
              <div className="space-y-2">
                <DrawerFacts
                  items={[
                    { label: "Legal entity", value: o.issuer.legalName },
                    {
                      label: "Tax",
                      value: `${o.issuer.regime.name} · ${(o.issuer.regime.rateBps / 100).toString()}%`,
                    },
                    {
                      label: o.issuer.regime.taxNumberLabel,
                      value: <span className="type-data">{o.issuer.vatNumberMasked || "—"}</span>,
                    },
                    { label: "Inherited from", value: o.issuer.inheritedFrom ?? "Own entity" },
                  ]}
                />
                {o.issuer.missing.length ? (
                  <p
                    className="type-small rounded-md bg-warning-soft px-3 py-2 text-warning-soft-foreground"
                    role="note"
                  >
                    Missing on the entity: {o.issuer.missing.join(", ")}.
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="type-small text-muted">
                No invoicing entity is assigned to this branch.
              </p>
            )}
          </DrawerSection>
          <DrawerSection title={`Refunds (${o.refunds.length})`}>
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
                      to {r.destination === "wallet" ? "wallet" : "card"} · {reasonLabel(r.reason)}
                    </span>
                    {r.creditNote ? (
                      <span className="type-small ms-auto text-muted">
                        Credit note <span className="type-data">{r.creditNote.number}</span>
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="type-small text-muted">No refunds.</p>
            )}
          </DrawerSection>
          <DrawerSection title={`Returns (${o.returns.length})`}>
            {o.returns.length ? (
              <ul className="divide-y divide-separator rounded-md border border-separator">
                {o.returns.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-x-3 px-3 py-2 text-sm">
                    <span className="font-medium">
                      {r.itemName} × {r.quantity}
                    </span>
                    <span className="text-muted">{RETURN_STATUS[r.status].label}</span>
                    <span className="type-small ms-auto text-muted">
                      {r.resolution === "exchange"
                        ? `Exchange${r.exchangeVariant ? ` → ${r.exchangeVariant}` : ""}`
                        : "Refund"}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="type-small text-muted">No returns.</p>
            )}
          </DrawerSection>
          <DrawerSection title={`Cases (${o.cases.length})`}>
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
                    <span className="ms-auto text-muted">{CASE_STATUS[c.status].label}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="type-small text-muted">No resolution cases.</p>
            )}
          </DrawerSection>
          <DrawerSection title="History">
            <HistoryTab id={o.id} limit={8} targetType="order" />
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
  return (
    <ol aria-label="Order timeline" className="flex flex-wrap gap-x-2 gap-y-3">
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
              <span className="block text-sm font-medium">{ORDER_STATUS[s.status].label}</span>
              <span className="type-small block text-muted">
                {s.at
                  ? formatDateTime(s.at)
                  : s.state === "skipped"
                    ? "Skipped"
                    : s.state === "current"
                      ? "Now"
                      : "Upcoming"}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function LinesTable({ order }: { order: OrderView }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] text-sm">
        <caption className="sr-only">Order lines</caption>
        <thead>
          <tr className="type-label text-muted">
            <th className="py-1 text-start font-semibold" scope="col">
              Item
            </th>
            <th className="py-1 text-end font-semibold" scope="col">
              Qty
            </th>
            <th className="py-1 text-end font-semibold" scope="col">
              Unit
            </th>
            <th className="py-1 text-end font-semibold" scope="col">
              Discount
            </th>
            <th className="py-1 text-end font-semibold" scope="col">
              VAT
            </th>
            <th className="py-1 text-end font-semibold" scope="col">
              Total
            </th>
          </tr>
        </thead>
        <tbody>
          {order.lines.map((l) => (
            <tr key={l.id} className="border-t border-separator align-top">
              <th className="py-1.5 pe-2 text-start font-normal" scope="row">
                <span className="block">{l.description}</span>
                <span className="type-small block text-muted">
                  {[l.athleteName, l.variant ? `Size ${l.variant}` : null]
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
              Subtotal
            </th>
            <td className="py-1 text-end">{money(order.subtotal)}</td>
          </tr>
          {order.discount.amountMinor ? (
            <tr className="text-muted">
              <th className="py-1 text-start font-normal" colSpan={5} scope="row">
                Discount
              </th>
              <td className="py-1 text-end">−{money(order.discount)}</td>
            </tr>
          ) : null}
          <tr className="text-muted">
            <th className="py-1 text-start font-normal" colSpan={5} scope="row">
              VAT
            </th>
            <td className="py-1 text-end">{money(order.tax)}</td>
          </tr>
          <tr className="border-t border-separator font-semibold">
            <th className="py-1 text-start" colSpan={5} scope="row">
              Total
            </th>
            <td className="py-1 text-end">{money(order.total)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
