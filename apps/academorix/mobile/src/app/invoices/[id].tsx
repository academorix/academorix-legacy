import { useFamily, useInvoice, useLoadedMemberConfig } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { formatMoney } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { Wallet } from "lucide-react-native";
import { Fragment } from "react";
import { ActivityIndicator, Text, View } from "react-native";

import { InvoicePdfButton } from "@/src/components/commerce/invoice-pdf-button";
import { PayLinkButton } from "@/src/components/commerce/pay-link-button";
import { PayOfflineNote } from "@/src/components/commerce/pay-offline-note";
import { WalletPayButton } from "@/src/components/commerce/wallet-pay-button";
import { isPayable } from "@/src/components/family/money";
import { PayerNote } from "@/src/components/family/payer-note";
import { INVOICE } from "@/src/components/status/status";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { ProductLockup } from "@/src/components/ui/product-lockup";
import { DisplayNum, Eyebrow } from "@/src/components/ui/typography";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Rise } from "@/src/components/ui/rise";
import { Card, Section } from "@/src/components/ui/section";
import { Face } from "@/src/components/ui/staff-avatar";
import { SuccessTick } from "@/src/components/ui/success-tick";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { shortDate } from "@/src/functions/format.function";
import { primarySportKey } from "@/src/functions/sport-theme.function";
import { useSignedIn } from "@/src/components/session/session";
import { useI18n } from "@/src/components/i18n/i18n";
import { useCardPayments } from "@/src/components/stripe-provider/stripe-provider";

/**
 * F6 — one child's invoice: the tone pool of the child's programme, the amount (plain integer
 * money, never animated), lines, totals, and (payer only) what happens next and the one accent
 * action, Pay. A paid invoice carries a tick beside its status and reads as the receipt. The "Pay
 * by Academorix" lockup closes the screen once.
 */
export default function InvoiceDetail() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me } = useSignedIn();
  const q = useInvoice(id as Id<"invoice">);
  const family = useFamily();
  const online = useIsOnline();
  // The in-app card form (a Stripe test key only, `src/functions/stripe.function.ts`). When it isn't ready but the
  // academy takes cards, Pay opens the payer's pay link in the browser; when the academy takes no
  // cards, no Pay button: the family pays the academy directly and the academy records it.
  const cards = useCardPayments();
  const cardsReady = cards.state === "ready";
  const payInBrowser = !cardsReady && cards.academyTakesCards;
  // The academy's Payment Config not loaded yet: how to pay is unknown, never "pay directly" (ACA-676).
  const cardsUnknown = useLoadedMemberConfig() === undefined && !cardsReady;

  return (
    <>
      <Stack.Screen options={{ title: q.data ? q.data.number : t("mobile.header.invoice") }} />
      <QueryState query={q} title={t("mobile.queryState.title.invoice")}>
        {(inv) => {
          const s = INVOICE[inv.status];
          const child = family.data?.children.find((c) => c.athlete.id === inv.athleteId);
          const isPayer = inv.payerUserId === me.user.id;
          const payable = isPayable(inv);
          const overdue = inv.status === "overdue";
          const sportKey = child ? primarySportKey(child.enrollments) : null;
          return (
            <Screen
              testID="invoice.content"
              onRefresh={() => Promise.all([q.refetch(), family.refetch()])}
            >
              <ToneGlow testID="invoice.glow" programme={sportKey} height={240} />
              {online ? null : (
                <Text
                  testID="invoice.stale"
                  accessibilityLiveRegion="polite"
                  className="px-1 font-body text-xs text-muted"
                >
                  {t("mobile.offline.staleAmounts")}
                </Text>
              )}
              <Rise index={0}>
                <Card className="gap-4">
                  <View className="flex-row items-start justify-between gap-3">
                    <View className="flex-1 gap-1">
                      <Eyebrow>
                        {payable ? t("mobile.invoice.amountDue") : t("mobile.invoice.total")}
                      </Eyebrow>
                      <DisplayNum className="text-5xl leading-[48px]">
                        {formatMoney(payable ? inv.amountDue : inv.total)}
                      </DisplayNum>
                    </View>
                    <View className="items-end gap-2">
                      <Pill label={t(s.labelKey)} tone={s.tone} />
                      {inv.status === "paid" ? (
                        <SuccessTick size={24} label={t(s.labelKey)} testID="invoice.paidTick" />
                      ) : null}
                    </View>
                  </View>
                  {child ? (
                    <View className="flex-row items-center gap-2">
                      <Face
                        kind="athlete"
                        size="sm"
                        firstName={child.athlete.firstName}
                        lastName={child.athlete.lastName}
                        photoUrl={child.athlete.photoUrl}
                        seed={child.athlete.id}
                        avatar={child.athlete.avatar}
                        sportKey={sportKey}
                      />
                      <Text className="font-body-medium text-sm text-foreground">
                        {child.athlete.firstName} {child.athlete.lastName}
                      </Text>
                    </View>
                  ) : null}
                  <View className="gap-1">
                    <Row label={t("mobile.header.invoice")} value={inv.number} />
                    <Row label={t("mobile.invoice.issued")} value={shortDate(inv.issuedOn)} />
                    <Row
                      label={t("mobile.invoice.due")}
                      value={shortDate(inv.dueOn)}
                      tone={overdue ? "danger" : undefined}
                    />
                  </View>
                </Card>
              </Rise>

              <Rise index={1}>
                <Section title={t("mobile.invoice.details")}>
                  <Card className="gap-3">
                    {inv.lines.map((l, i) => (
                      <Fragment key={`${l.description}-${i}`}>
                        <View className="flex-row gap-3">
                          <View className="flex-1">
                            <Text className="font-body-medium text-sm text-foreground">
                              {l.description}
                            </Text>
                            {l.quantity !== 1 ? (
                              <Text className="font-body text-xs text-muted">
                                {l.quantity} × {formatMoney(l.unit)}
                              </Text>
                            ) : null}
                          </View>
                          <Text className="font-body-medium text-sm text-foreground">
                            {formatMoney(l.total)}
                          </Text>
                        </View>
                      </Fragment>
                    ))}
                    <View className="h-px bg-border" />
                    <Row label={t("mobile.invoice.subtotal")} value={formatMoney(inv.subtotal)} />
                    {inv.discount.amountMinor > 0 ? (
                      <Row
                        label={t("mobile.invoice.discount")}
                        value={`−${formatMoney(inv.discount)}`}
                        tone="success"
                      />
                    ) : null}
                    <Row label={t("mobile.invoice.tax")} value={formatMoney(inv.tax)} />
                    <View className="h-px bg-border" />
                    <Row label={t("mobile.invoice.total")} value={formatMoney(inv.total)} strong />
                    {inv.amountDue.amountMinor !== inv.total.amountMinor ? (
                      <Row
                        label={t("mobile.invoice.amountDue")}
                        value={formatMoney(inv.amountDue)}
                        strong
                      />
                    ) : null}
                  </Card>
                </Section>
              </Rise>

              <Rise index={2} className="gap-6">
                {!online && payable && isPayer ? (
                  <Text
                    testID="invoice.offline"
                    accessibilityLiveRegion="polite"
                    className="px-1 font-body text-sm text-muted"
                  >
                    {t("mobile.offline.payNeedsConnection")}
                  </Text>
                ) : null}
                {payable ? (
                  isPayer ? (
                    <View className="gap-3">
                      {cardsReady ? (
                        <View
                          testID="invoice.beforePay"
                          className="flex-row items-center gap-3 px-1"
                        >
                          <Icon as={Wallet} size={18} color="muted" />
                          <Text className="flex-1 font-body text-sm text-muted">
                            {t("mobile.invoice.beforePay")}
                          </Text>
                        </View>
                      ) : null}
                      {cardsReady ? (
                        <Button
                          testID="invoice.pay"
                          size="lg"
                          variant="primary"
                          isDisabled={!online}
                          onPress={() =>
                            router.push({
                              pathname: "/pay/[invoiceId]",
                              params: { invoiceId: inv.id },
                            })
                          }
                          accessibilityLabel={t("mobile.invoice.pay", {
                            amount: formatMoney(inv.amountDue),
                          })}
                        >
                          <Button.Label className="font-body-semibold">
                            {t("mobile.invoice.pay", { amount: formatMoney(inv.amountDue) })}
                          </Button.Label>
                        </Button>
                      ) : cardsUnknown ? (
                        <View
                          testID="invoice.checkingCards"
                          className="flex-row items-center gap-2 px-1"
                          accessible
                          accessibilityRole="progressbar"
                          accessibilityLabel={t("mobile.pay.split.checkingCards")}
                        >
                          <ActivityIndicator />
                          <Text className="font-body text-sm text-muted">
                            {t("mobile.pay.split.checkingCards")}
                          </Text>
                        </View>
                      ) : payInBrowser ? (
                        <PayLinkButton
                          amount={inv.amountDue}
                          invoiceId={inv.id}
                          isPaid={async () => (await q.refetch()).data?.status === "paid"}
                        />
                      ) : (
                        <View testID="invoice.howToPay">
                          <PayOfflineNote what="invoice" />
                        </View>
                      )}
                      <WalletPayButton invoiceId={inv.id} />
                    </View>
                  ) : (
                    <Card className="gap-1">
                      <PayerNote
                        athleteId={inv.athleteId}
                        payerUserId={inv.payerUserId}
                        isPayer={false}
                      />
                      <Text className="font-body text-sm text-muted">
                        {t("mobile.invoice.payerOnly")}
                      </Text>
                    </Card>
                  )
                ) : null}
                <InvoicePdfButton invoiceId={inv.id} />
                <ProductLockup product="pay" testID="invoice.lockup" />
              </Rise>
            </Screen>
          );
        }}
      </QueryState>
    </>
  );
}

function Row({
  label,
  value,
  tone,
  strong,
}: {
  label: string;
  value: string;
  tone?: "danger" | "success";
  strong?: boolean;
}) {
  const color =
    tone === "danger" ? "text-danger" : tone === "success" ? "text-success" : "text-foreground";
  return (
    <View className="flex-row justify-between">
      <Text
        className={`text-sm ${strong ? "font-body-semibold text-foreground" : "font-body text-muted"}`}
      >
        {label}
      </Text>
      <Text
        className={`text-sm ${strong ? "font-heading-semibold text-base" : "font-body-medium"} ${color}`}
      >
        {value}
      </Text>
    </View>
  );
}
