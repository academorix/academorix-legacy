import type { OrderView } from "@academorix/api";
import { useOrder } from "@academorix/api/react";
import {
  formatMoney,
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
  ORDER_STATUS,
  REFUND_DESTINATION_KEY,
  REFUND_REASON_KEY,
  REFUND_STATUS,
  RETURN_REASON_KEY,
  RETURN_RESOLUTION_KEY,
  RETURN_STATUS,
} from "@/src/components/commerce/labels";
import { OrderTimeline } from "@/src/components/commerce/order-timeline";
import { KeyValue, NavRow, RowDivider } from "@/src/components/commerce/rows";
import { OrderCollection } from "@/src/components/shop/order-collection";
import { OrderLineRows } from "@/src/components/shop/order-lines";
import { OrderPayAction } from "@/src/components/shop/order-pay-action";
import { INVOICE } from "@/src/components/status/status";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { ProductLockup } from "@/src/components/ui/product-lockup";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { DisplayNum, Eyebrow } from "@/src/components/ui/typography";
import { shortDate } from "@/src/functions/format.function";
import { useRouteOn } from "@/src/functions/modules.function";
import { useSignedIn } from "@/src/components/session/session";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * One order: where it is (tracker), the collection code when the server has one, what's on it
 * (lines with picture, child, variant, discount and VAT), totals and how it was paid, the tax
 * invoice, and any refunds / returns / cases. Actions come from the server's `can` block: only the
 * payer sees pay / refund / return. Money is the server's integer minor units through
 * `formatMoney`, plain text, never animated. The Pay lockup closes the screen once.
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
  // Help requests and returns are their own module (off in production): not offered when it is off.
  const casesOn = useRouteOn("/cases");
  const returnsOn = useRouteOn("/return");
  const canReturn = o.can.requestReturn && kitLines.length > 0 && returnsOn;
  const canOpenCase = o.can.openCase && casesOn;

  return (
    <Screen testID="order.detail" onRefresh={onRefresh}>
      <ToneGlow testID="order.detail.glow" height={260} />
      <Rise index={0}>
        <Card className="gap-4">
          <View className="flex-row items-start justify-between gap-3">
            <View className="flex-1 gap-1">
              <Eyebrow>
                {toPay ? t("mobile.orders.detail.toPay") : t("mobile.orders.detail.total")}
              </Eyebrow>
              <DisplayNum testID="order.detail.amount" className="text-5xl leading-[48px]">
                {formatMoney(due)}
              </DisplayNum>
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
          <OrderPayAction order={o} />
        </Card>
      </Rise>

      {/* Gap: the family read of an order has no collection code or point yet. */}
      <OrderCollection collection={null} />

      <Rise index={2}>
        <Section title={t("mobile.orders.detail.progress")}>
          <Card>
            <OrderTimeline steps={o.timeline} />
          </Card>
        </Section>
      </Rise>

      <Rise index={3}>
        <Section title={t("mobile.orders.detail.items")}>
          <Card className="gap-3">
            <OrderLineRows lines={o.lines} />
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
      </Rise>

      {o.invoice ? (
        <Rise index={4}>
          <Section title={t("mobile.orders.detail.taxInvoice")}>
            <Card className="p-0">
              <NavRow
                testID="order.invoice"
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
        </Rise>
      ) : null}

      {o.refunds.length > 0 ? (
        <Rise index={5}>
          <Section title={t("mobile.orders.detail.refunds")}>
            <Card className="gap-3">
              {o.refunds.map((r, i) => {
                const st = REFUND_STATUS[r.status];
                return (
                  <Fragment key={r.id}>
                    {i > 0 ? <View className="h-px bg-border" /> : null}
                    <View testID={`order.refund.${r.id}`} className="flex-row items-start gap-3">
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
        </Rise>
      ) : null}

      {o.returns.length > 0 ? (
        <Rise index={5}>
          <Section title={t("mobile.orders.detail.returns")}>
            <Card className="gap-3">
              {o.returns.map((r, i) => {
                const st = RETURN_STATUS[r.status];
                return (
                  <Fragment key={r.id}>
                    {i > 0 ? <View className="h-px bg-border" /> : null}
                    <View testID={`order.return.${r.id}`} className="flex-row items-start gap-3">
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
        </Rise>
      ) : null}

      {casesOn && o.cases.length > 0 ? (
        <Rise index={5}>
          <Section title={t("mobile.orders.detail.helpRequests")}>
            <Card className="p-0">
              {o.cases.map((c, i) => (
                <Fragment key={c.id}>
                  {i > 0 ? <RowDivider /> : null}
                  <NavRow
                    testID={`order.case.${c.id}`}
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
        </Rise>
      ) : null}

      <Rise index={6} className="gap-3">
        {o.can.requestRefund || canReturn || canOpenCase ? (
          <View className="gap-2">
            {canReturn ? (
              <Button
                testID="order.return"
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
                testID="order.refund"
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
                testID="order.help"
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
        {/* The Pay lockup goes where money is paid or a receipt is shown (ui.md): not on an order that is
            cancelled, a draft, or still to pay with no way to pay it here. */}
        {o.can.pay ||
        (o.status !== "cancelled" && o.status !== "draft" && o.status !== "pending_payment") ? (
          <ProductLockup product="pay" testID="order.detail.lockup" />
        ) : null}
      </Rise>
    </Screen>
  );
}
