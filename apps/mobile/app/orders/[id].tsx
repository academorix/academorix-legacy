import type { OrderView } from "@academorix/api";
import { useOrder, useWallet } from "@academorix/api/react";
import {
  formatMoney,
  type Money,
  type OrderId,
  type RefundReason,
  type ReturnReason,
} from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { LifeBuoy, MessageCircle, PackageOpen, Receipt, Undo2 } from "lucide-react-native";
import { Fragment } from "react";
import { Text, View } from "react-native";

import {
  CASE_STATUS,
  ORDER_KIND_KEY,
  ORDER_STATUS,
  REFUND_DESTINATION_KEY,
  REFUND_REASON_KEY,
  REFUND_STATUS,
  RETURN_REASON_KEY,
  RETURN_RESOLUTION_KEY,
  RETURN_STATUS,
} from "@/components/commerce/labels";
import { OrderTimeline } from "@/components/commerce/order-timeline";
import { PayOfflineNote } from "@/components/commerce/pay-offline-note";
import { KeyValue, NavRow, RowDivider } from "@/components/commerce/rows";
import { INVOICE } from "@/components/status";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { DisplayNum, Eyebrow } from "@/components/ui/typography";
import { shortDate } from "@/lib/format";
import { useRouteOn } from "@/lib/modules";
import { useSignedIn } from "@/lib/session";
import { useI18n } from "@/lib/i18n";
import { useCardPayments } from "@/lib/stripe-provider";

/**
 * One order: where it is (tracker), what's on it (lines with child, variant, discount and
 * VAT), totals and how it was paid, the tax invoice, and any refunds / returns / cases.
 * Actions come from the server's `can` block — only the payer sees pay / refund / return.
 */
export default function OrderDetail() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useOrder((id ?? null) as OrderId | null);
  return (
    <>
      <Stack.Screen options={{ title: q.data ? q.data.number : t("mobile.header.order") }} />
      <QueryState query={q}>
        {(o) => <OrderBody order={o} onRefresh={() => q.refetch()} />}
      </QueryState>
    </>
  );
}

function OrderBody({
  order: o,
  onRefresh,
}: {
  order: OrderView;
  onRefresh: () => Promise<unknown>;
}) {
  const { t } = useI18n();
  const { me } = useSignedIn();
  const s = ORDER_STATUS[o.status];
  const toPay = o.status === "pending_payment";
  const due = o.invoice && toPay ? o.invoice.amountDue : o.total;
  const paidFromWallet = o.paidFromWallet.amountMinor > 0;
  const paidByCard = o.paidByCard.amountMinor > 0;
  const kitLines = o.lines.filter((l) => l.kind === "kit");
  // The pay sheet takes a card (Stripe) and / or wallet credit: with no card payments and no
  // usable credit here, no Pay button — the family pays the academy directly. Help requests and
  // returns are their own module (off in production): not offered when it is off.
  const cardsReady = useCardPayments().state === "ready";
  const walletOn = useRouteOn("/wallet");
  const casesOn = useRouteOn("/cases");
  const returnsOn = useRouteOn("/return");
  const canReturn = o.can.requestReturn && kitLines.length > 0 && returnsOn;
  const canOpenCase = o.can.openCase && casesOn;

  return (
    <Screen onRefresh={onRefresh}>
      <Card className="gap-4">
        <View className="flex-row items-start justify-between gap-3">
          <View className="flex-1 gap-1">
            <Eyebrow>
              {toPay ? t("mobile.orders.detail.toPay") : t("mobile.orders.detail.total")}
            </Eyebrow>
            <DisplayNum className="text-5xl leading-[48px]">{formatMoney(due)}</DisplayNum>
          </View>
          <Pill label={t(s.labelKey)} tone={s.tone} />
        </View>
        <View className="gap-1">
          <KeyValue label={t("mobile.header.order")} value={o.number} />
          <KeyValue label={t("mobile.orders.detail.placed")} value={shortDate(o.createdAt)} />
          {o.payer.userId !== me.user.id ? (
            <KeyValue label={t("mobile.orders.detail.payer")} value={o.payer.name} />
          ) : null}
          {o.promoCode ? (
            <KeyValue label={t("mobile.orders.detail.promoCode")} value={o.promoCode} />
          ) : null}
        </View>
        {o.can.pay ? (
          cardsReady ? (
            <PayButton orderId={o.id} due={due} />
          ) : walletOn ? (
            <WalletPayOrOffline orderId={o.id} due={due} />
          ) : (
            <PayOfflineNote what="order" />
          )
        ) : toPay ? (
          <Text className="font-body text-sm text-muted">
            {t("mobile.orders.detail.onlyPayer", { name: o.payer.name })}
          </Text>
        ) : null}
      </Card>

      <Section title={t("mobile.orders.detail.progress")}>
        <Card>
          <OrderTimeline steps={o.timeline} />
        </Card>
      </Section>

      <Section title={t("mobile.orders.detail.items")}>
        <Card className="gap-3">
          {o.lines.map((l, i) => (
            <Fragment key={l.id}>
              {i > 0 ? <View className="h-px bg-border" /> : null}
              <View className="gap-1">
                <View className="flex-row gap-3">
                  <View className="flex-1 gap-0.5">
                    <Text className="font-body-semibold text-sm text-foreground">
                      {l.description}
                    </Text>
                    <Text className="font-body text-xs text-muted">
                      {[t(ORDER_KIND_KEY[l.kind]), l.athleteName, l.variant]
                        .filter(Boolean)
                        .join(" · ")}
                    </Text>
                    {l.quantity !== 1 ? (
                      <Text className="font-body text-xs text-muted">
                        {l.quantity} × {formatMoney(l.unit)}
                      </Text>
                    ) : null}
                  </View>
                  <Text
                    className="font-body-medium text-sm text-foreground"
                    style={{ fontVariant: ["tabular-nums"] }}
                  >
                    {formatMoney(l.total)}
                  </Text>
                </View>
                {l.discount.amountMinor > 0 ? (
                  <KeyValue
                    label={t("mobile.orders.detail.discount")}
                    value={`−${formatMoney(l.discount)}`}
                    tone="success"
                  />
                ) : null}
                {l.tax.amountMinor > 0 ? (
                  <KeyValue
                    label={t("mobile.orders.detail.vat")}
                    value={formatMoney(l.tax)}
                    tone="muted"
                  />
                ) : null}
                {l.kind === "kit" && l.returnWindowEndsOn ? (
                  <Text className="font-body text-xs text-muted">
                    {l.returnBlocker ??
                      t("mobile.orders.detail.returnableUntil", {
                        date: shortDate(l.returnWindowEndsOn),
                      })}
                  </Text>
                ) : null}
              </View>
            </Fragment>
          ))}
          <View className="h-px bg-border" />
          <KeyValue label={t("mobile.orders.detail.subtotal")} value={formatMoney(o.subtotal)} />
          {o.discount.amountMinor > 0 ? (
            <KeyValue
              label={t("mobile.orders.detail.discounts")}
              value={`−${formatMoney(o.discount)}`}
              tone="success"
            />
          ) : null}
          <KeyValue label={t("mobile.orders.detail.vat")} value={formatMoney(o.tax)} />
          <View className="h-px bg-border" />
          <KeyValue label={t("mobile.orders.detail.total")} value={formatMoney(o.total)} strong />
          {paidFromWallet ? (
            <KeyValue
              label={t("mobile.orders.detail.paidWallet")}
              value={formatMoney(o.paidFromWallet)}
            />
          ) : null}
          {paidByCard ? (
            <KeyValue
              label={t("mobile.orders.detail.paidCard")}
              value={formatMoney(o.paidByCard)}
            />
          ) : null}
          {o.refunded.amountMinor > 0 ? (
            <KeyValue
              label={t("mobile.labels.state.refunded")}
              value={`−${formatMoney(o.refunded)}`}
              tone="success"
            />
          ) : null}
          {o.issuer ? (
            <Text className="pt-1 font-body text-xs text-muted">
              {o.issuer.vatNumberMasked
                ? t("mobile.orders.detail.soldByVat", {
                    name: o.issuer.legalName,
                    number: o.issuer.vatNumberMasked,
                  })
                : t("mobile.orders.detail.soldBy", { name: o.issuer.legalName })}
            </Text>
          ) : null}
        </Card>
      </Section>

      {o.invoice ? (
        <Section title={t("mobile.orders.detail.taxInvoice")}>
          <Card className="p-0">
            <NavRow
              icon={Receipt}
              title={o.invoice.number}
              detail={
                o.invoice.amountDue.amountMinor > 0
                  ? t("mobile.orders.detail.dueOn", {
                      amount: formatMoney(o.invoice.amountDue),
                      date: shortDate(o.invoice.dueOn),
                    })
                  : t("mobile.orders.detail.settled")
              }
              trailing={
                <Pill
                  label={t(INVOICE[o.invoice.status].labelKey)}
                  tone={INVOICE[o.invoice.status].tone}
                />
              }
              onPress={() =>
                router.push({ pathname: "/invoices/[id]", params: { id: o.invoice!.id } })
              }
              accessibilityLabel={t("mobile.orders.detail.invoiceA11y", {
                number: o.invoice.number,
                status: t(INVOICE[o.invoice.status].labelKey),
              })}
            />
          </Card>
        </Section>
      ) : null}

      {o.refunds.length > 0 ? (
        <Section title={t("mobile.orders.detail.refunds")}>
          <Card className="gap-3">
            {o.refunds.map((r, i) => {
              const st = REFUND_STATUS[r.status];
              return (
                <Fragment key={r.id}>
                  {i > 0 ? <View className="h-px bg-border" /> : null}
                  <View className="flex-row items-start gap-3">
                    <View className="flex-1 gap-0.5">
                      <Text className="font-body-semibold text-sm text-foreground">
                        {t("mobile.orders.detail.refundTo", {
                          amount: formatMoney(r.amount),
                          destination: t(REFUND_DESTINATION_KEY[r.destination]).toLowerCase(),
                        })}
                      </Text>
                      <Text className="font-body text-xs text-muted">
                        {t("mobile.orders.detail.refundAsked", {
                          reason: t(REFUND_REASON_KEY[r.reason as RefundReason]),
                          date: shortDate(r.requestedAt),
                        })}
                      </Text>
                      {r.status === "pending_approval" ? (
                        <Text className="font-body text-xs text-muted">
                          {t("mobile.orders.detail.refundReview")}
                        </Text>
                      ) : null}
                      {r.decisionNote ? (
                        <Text className="font-body text-xs text-muted">“{r.decisionNote}”</Text>
                      ) : null}
                      {r.creditNote ? (
                        <Text className="font-body text-xs text-muted">
                          {t("mobile.orders.detail.creditNote", { number: r.creditNote.number })}
                        </Text>
                      ) : null}
                      {r.status === "failed" ? (
                        <Text className="font-body text-xs text-danger">
                          {r.resolution === "reissued_to_wallet"
                            ? t("mobile.orders.detail.refundReissued")
                            : t("mobile.orders.detail.refundFailed")}
                        </Text>
                      ) : null}
                      {r.debitNote ? (
                        <Text className="font-body text-xs text-muted">
                          {t("mobile.orders.detail.debitNote", { number: r.debitNote.number })}
                        </Text>
                      ) : null}
                    </View>
                    <Pill label={t(st.labelKey)} tone={st.tone} />
                  </View>
                </Fragment>
              );
            })}
          </Card>
        </Section>
      ) : null}

      {o.returns.length > 0 ? (
        <Section title={t("mobile.orders.detail.returns")}>
          <Card className="gap-3">
            {o.returns.map((r, i) => {
              const st = RETURN_STATUS[r.status];
              return (
                <Fragment key={r.id}>
                  {i > 0 ? <View className="h-px bg-border" /> : null}
                  <View className="flex-row items-start gap-3">
                    <View className="flex-1 gap-0.5">
                      <Text className="font-body-semibold text-sm text-foreground">
                        {r.quantity} × {r.itemName}
                      </Text>
                      <Text className="font-body text-xs text-muted">
                        {r.exchangeVariant
                          ? t("mobile.orders.detail.returnLineExchange", {
                              resolution: t(RETURN_RESOLUTION_KEY[r.resolution]),
                              variant: r.exchangeVariant,
                              reason: t(RETURN_REASON_KEY[r.reason as ReturnReason]),
                            })
                          : t("mobile.orders.detail.returnLine", {
                              resolution: t(RETURN_RESOLUTION_KEY[r.resolution]),
                              reason: t(RETURN_REASON_KEY[r.reason as ReturnReason]),
                            })}
                      </Text>
                    </View>
                    <Pill label={t(st.labelKey)} tone={st.tone} />
                  </View>
                </Fragment>
              );
            })}
          </Card>
        </Section>
      ) : null}

      {casesOn && o.cases.length > 0 ? (
        <Section title={t("mobile.orders.detail.helpRequests")}>
          <Card className="p-0">
            {o.cases.map((c, i) => (
              <Fragment key={c.id}>
                {i > 0 ? <RowDivider /> : null}
                <NavRow
                  icon={MessageCircle}
                  title={c.subject}
                  detail={c.number}
                  trailing={
                    <Pill
                      label={t(CASE_STATUS[c.status].labelKey)}
                      tone={CASE_STATUS[c.status].tone}
                    />
                  }
                  onPress={() => router.push({ pathname: "/cases/[id]", params: { id: c.id } })}
                />
              </Fragment>
            ))}
          </Card>
        </Section>
      ) : null}

      {o.can.requestRefund || canReturn || canOpenCase ? (
        <View className="gap-2">
          {canReturn ? (
            <Button
              variant="secondary"
              onPress={() =>
                router.push({ pathname: "/return/[orderId]", params: { orderId: o.id } })
              }
              accessibilityLabel={t("mobile.orders.detail.returnKit")}
            >
              <Icon as={PackageOpen} size={18} />
              <Button.Label className="font-body-semibold">
                {t("mobile.orders.detail.returnKit")}
              </Button.Label>
            </Button>
          ) : null}
          {o.can.requestRefund ? (
            <Button
              variant="secondary"
              onPress={() =>
                router.push({ pathname: "/refund/[orderId]", params: { orderId: o.id } })
              }
              accessibilityLabel={t("mobile.orders.detail.requestRefundA11y", {
                amount: formatMoney(o.refundable),
              })}
            >
              <Icon as={Undo2} mirror size={18} />
              <Button.Label className="font-body-semibold">
                {t("mobile.orders.detail.requestRefund")}
              </Button.Label>
            </Button>
          ) : null}
          {canOpenCase ? (
            <Button
              variant="ghost"
              onPress={() => router.push({ pathname: "/cases/new", params: { orderId: o.id } })}
              accessibilityLabel={t("mobile.orders.detail.getHelp")}
            >
              <Icon as={LifeBuoy} size={18} />
              <Button.Label className="font-body-semibold">
                {t("mobile.orders.detail.getHelp")}
              </Button.Label>
            </Button>
          ) : null}
        </View>
      ) : null}
    </Screen>
  );
}

/** "Pay …" — opens the pay sheet (card and / or wallet credit). */
function PayButton({ orderId, due }: { orderId: OrderView["id"]; due: Money }) {
  const { t } = useI18n();
  return (
    <Button
      size="lg"
      onPress={() => router.push({ pathname: "/pay-split", params: { orderId } })}
      accessibilityLabel={t("mobile.orders.detail.payAmount", { amount: formatMoney(due) })}
    >
      <Button.Label className="font-body-semibold">
        {t("mobile.orders.detail.payAmount", { amount: formatMoney(due) })}
      </Button.Label>
    </Button>
  );
}

/** No card payments: "Pay …" only with usable wallet credit, else how to pay the academy. */
function WalletPayOrOffline({ orderId, due }: { orderId: OrderView["id"]; due: Money }) {
  const usable = useWallet().data?.usable;
  return usable && usable.amountMinor > 0 ? (
    <PayButton orderId={orderId} due={due} />
  ) : (
    <PayOfflineNote what="order" />
  );
}
