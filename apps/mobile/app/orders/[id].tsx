import type { OrderView } from "@academorix/api";
import { useOrder } from "@academorix/api/react";
import { formatMoney, REFUND_REASONS, RETURN_REASONS, type OrderId } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { LifeBuoy, MessageCircle, PackageOpen, Receipt, Undo2 } from "lucide-react-native";
import { Fragment } from "react";
import { Text, View } from "react-native";

import {
  CASE_STATUS,
  ORDER_KIND,
  ORDER_STATUS,
  REFUND_DESTINATION,
  REFUND_STATUS,
  RETURN_RESOLUTION,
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
import { useCardPayments } from "@/lib/stripe-provider";

const refundReason = (code: string) => REFUND_REASONS.find((r) => r.code === code)?.label ?? code;
const returnReason = (code: string) => RETURN_REASONS.find((r) => r.code === code)?.label ?? code;

/**
 * One order: where it is (tracker), what's on it (lines with child, variant, discount and
 * VAT), totals and how it was paid, the tax invoice, and any refunds / returns / cases.
 * Actions come from the server's `can` block — only the payer sees pay / refund / return.
 */
export default function OrderDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useOrder((id ?? null) as OrderId | null);
  return (
    <>
      <Stack.Screen options={{ title: q.data ? q.data.number : "Order" }} />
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
  const { me } = useSignedIn();
  const s = ORDER_STATUS[o.status];
  const toPay = o.status === "pending_payment";
  const due = o.invoice && toPay ? o.invoice.amountDue : o.total;
  const paidFromWallet = o.paidFromWallet.amountMinor > 0;
  const paidByCard = o.paidByCard.amountMinor > 0;
  const kitLines = o.lines.filter((l) => l.kind === "kit");
  // The pay sheet takes a card (Stripe) and / or wallet credit: with neither available here,
  // no Pay button — the family pays the academy directly. Help requests and returns are their
  // own module (off in production): not offered when it is off.
  const cardsReady = useCardPayments().state === "ready";
  const walletOn = useRouteOn("/wallet");
  const casesOn = useRouteOn("/cases");
  const returnsOn = useRouteOn("/return");
  const canPay = o.can.pay && (cardsReady || walletOn);
  const canReturn = o.can.requestReturn && kitLines.length > 0 && returnsOn;
  const canOpenCase = o.can.openCase && casesOn;

  return (
    <Screen onRefresh={onRefresh}>
      <Card className="gap-4">
        <View className="flex-row items-start justify-between gap-3">
          <View className="flex-1 gap-1">
            <Eyebrow>{toPay ? "To pay" : "Total"}</Eyebrow>
            <DisplayNum className="text-5xl leading-[48px]">{formatMoney(due)}</DisplayNum>
          </View>
          <Pill label={s.label} tone={s.tone} />
        </View>
        <View className="gap-1">
          <KeyValue label="Order" value={o.number} />
          <KeyValue label="Placed" value={shortDate(o.createdAt)} />
          {o.payer.userId !== me.user.id ? <KeyValue label="Payer" value={o.payer.name} /> : null}
          {o.promoCode ? <KeyValue label="Promo code" value={o.promoCode} /> : null}
        </View>
        {canPay ? (
          <Button
            size="lg"
            onPress={() => router.push({ pathname: "/pay-split", params: { orderId: o.id } })}
            accessibilityLabel={`Pay ${formatMoney(due)}`}
          >
            <Button.Label className="font-body-semibold">Pay {formatMoney(due)}</Button.Label>
          </Button>
        ) : o.can.pay ? (
          <PayOfflineNote what="order" />
        ) : toPay ? (
          <Text className="font-body text-sm text-muted">
            Only the designated payer ({o.payer.name}) can pay this order.
          </Text>
        ) : null}
      </Card>

      <Section title="Progress">
        <Card>
          <OrderTimeline steps={o.timeline} />
        </Card>
      </Section>

      <Section title="Items">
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
                      {[ORDER_KIND[l.kind], l.athleteName, l.variant].filter(Boolean).join(" · ")}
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
                  <KeyValue label="Discount" value={`−${formatMoney(l.discount)}`} tone="success" />
                ) : null}
                {l.tax.amountMinor > 0 ? (
                  <KeyValue label="VAT" value={formatMoney(l.tax)} tone="muted" />
                ) : null}
                {l.kind === "kit" && l.returnWindowEndsOn ? (
                  <Text className="font-body text-xs text-muted">
                    {l.returnBlocker ?? `Returnable until ${shortDate(l.returnWindowEndsOn)}`}
                  </Text>
                ) : null}
              </View>
            </Fragment>
          ))}
          <View className="h-px bg-border" />
          <KeyValue label="Subtotal" value={formatMoney(o.subtotal)} />
          {o.discount.amountMinor > 0 ? (
            <KeyValue label="Discounts" value={`−${formatMoney(o.discount)}`} tone="success" />
          ) : null}
          <KeyValue label="VAT" value={formatMoney(o.tax)} />
          <View className="h-px bg-border" />
          <KeyValue label="Total" value={formatMoney(o.total)} strong />
          {paidFromWallet ? (
            <KeyValue label="Paid with wallet credit" value={formatMoney(o.paidFromWallet)} />
          ) : null}
          {paidByCard ? <KeyValue label="Paid by card" value={formatMoney(o.paidByCard)} /> : null}
          {o.refunded.amountMinor > 0 ? (
            <KeyValue label="Refunded" value={`−${formatMoney(o.refunded)}`} tone="success" />
          ) : null}
          {o.issuer ? (
            <Text className="pt-1 font-body text-xs text-muted">
              Sold by {o.issuer.legalName}
              {o.issuer.vatNumberMasked ? ` · VAT ${o.issuer.vatNumberMasked}` : ""}
            </Text>
          ) : null}
        </Card>
      </Section>

      {o.invoice ? (
        <Section title="Tax invoice">
          <Card className="p-0">
            <NavRow
              icon={Receipt}
              title={o.invoice.number}
              detail={
                o.invoice.amountDue.amountMinor > 0
                  ? `${formatMoney(o.invoice.amountDue)} due ${shortDate(o.invoice.dueOn)}`
                  : "Settled"
              }
              trailing={
                <Pill
                  label={INVOICE[o.invoice.status].label}
                  tone={INVOICE[o.invoice.status].tone}
                />
              }
              onPress={() =>
                router.push({ pathname: "/invoices/[id]", params: { id: o.invoice!.id } })
              }
              accessibilityLabel={`Invoice ${o.invoice.number}, ${INVOICE[o.invoice.status].label}`}
            />
          </Card>
        </Section>
      ) : null}

      {o.refunds.length > 0 ? (
        <Section title="Refunds">
          <Card className="gap-3">
            {o.refunds.map((r, i) => {
              const st = REFUND_STATUS[r.status];
              return (
                <Fragment key={r.id}>
                  {i > 0 ? <View className="h-px bg-border" /> : null}
                  <View className="flex-row items-start gap-3">
                    <View className="flex-1 gap-0.5">
                      <Text className="font-body-semibold text-sm text-foreground">
                        {formatMoney(r.amount)} to {REFUND_DESTINATION[r.destination].toLowerCase()}
                      </Text>
                      <Text className="font-body text-xs text-muted">
                        {refundReason(r.reason)} · asked {shortDate(r.requestedAt)}
                      </Text>
                      {r.status === "pending_approval" ? (
                        <Text className="font-body text-xs text-muted">
                          The academy reviews every refund request — we'll let you know.
                        </Text>
                      ) : null}
                      {r.decisionNote ? (
                        <Text className="font-body text-xs text-muted">“{r.decisionNote}”</Text>
                      ) : null}
                      {r.creditNote ? (
                        <Text className="font-body text-xs text-muted">
                          Credit note {r.creditNote.number}
                        </Text>
                      ) : null}
                    </View>
                    <Pill label={st.label} tone={st.tone} />
                  </View>
                </Fragment>
              );
            })}
          </Card>
        </Section>
      ) : null}

      {o.returns.length > 0 ? (
        <Section title="Returns">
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
                        {RETURN_RESOLUTION[r.resolution]}
                        {r.exchangeVariant ? ` for ${r.exchangeVariant}` : ""} ·{" "}
                        {returnReason(r.reason)}
                      </Text>
                    </View>
                    <Pill label={st.label} tone={st.tone} />
                  </View>
                </Fragment>
              );
            })}
          </Card>
        </Section>
      ) : null}

      {casesOn && o.cases.length > 0 ? (
        <Section title="Help requests">
          <Card className="p-0">
            {o.cases.map((c, i) => (
              <Fragment key={c.id}>
                {i > 0 ? <RowDivider /> : null}
                <NavRow
                  icon={MessageCircle}
                  title={c.subject}
                  detail={c.number}
                  trailing={
                    <Pill label={CASE_STATUS[c.status].label} tone={CASE_STATUS[c.status].tone} />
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
              accessibilityLabel="Return or exchange kit"
            >
              <Icon as={PackageOpen} size={18} />
              <Button.Label className="font-body-semibold">Return or exchange kit</Button.Label>
            </Button>
          ) : null}
          {o.can.requestRefund ? (
            <Button
              variant="secondary"
              onPress={() =>
                router.push({ pathname: "/refund/[orderId]", params: { orderId: o.id } })
              }
              accessibilityLabel={`Request a refund, up to ${formatMoney(o.refundable)}`}
            >
              <Icon as={Undo2} mirror size={18} />
              <Button.Label className="font-body-semibold">Request a refund</Button.Label>
            </Button>
          ) : null}
          {canOpenCase ? (
            <Button
              variant="ghost"
              onPress={() => router.push({ pathname: "/cases/new", params: { orderId: o.id } })}
              accessibilityLabel="Get help with this order"
            >
              <Icon as={LifeBuoy} size={18} />
              <Button.Label className="font-body-semibold">Get help with this order</Button.Label>
            </Button>
          ) : null}
        </View>
      ) : null}
    </Screen>
  );
}
