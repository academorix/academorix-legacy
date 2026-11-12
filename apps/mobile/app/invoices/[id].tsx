import { useFamily, useInvoice } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { formatMoney } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { Fragment } from "react";
import { Text, View } from "react-native";

import { InvoicePdfButton } from "@/components/commerce/invoice-pdf-button";
import { PayLinkButton } from "@/components/commerce/pay-link-button";
import { PayOfflineNote } from "@/components/commerce/pay-offline-note";
import { WalletPayButton } from "@/components/commerce/wallet-pay-button";
import { isPayable } from "@/components/family/money";
import { PayerNote } from "@/components/family/payer-note";
import { INVOICE } from "@/components/status";
import { Avatar } from "@/components/ui/avatar";
import { Pill } from "@/components/ui/pill";
import { DisplayNum, Eyebrow } from "@/components/ui/typography";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { shortDate } from "@/lib/format";
import { useSignedIn } from "@/lib/session";
import { useI18n } from "@/lib/i18n";
import { useCardPayments } from "@/lib/stripe-provider";

/** F6 — one child's invoice: lines, totals, and (payer only) pay with a saved method. */
export default function InvoiceDetail() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me } = useSignedIn();
  const q = useInvoice(id as Id<"invoice">);
  const family = useFamily();
  // The in-app card form (a Stripe test key only, `lib/stripe.ts`). When it isn't ready but the
  // academy takes cards, Pay opens the payer's pay link in the browser; when the academy takes no
  // cards, no Pay button: the family pays the academy directly and the academy records it.
  const cards = useCardPayments();
  const cardsReady = cards.state === "ready";
  const payInBrowser = !cardsReady && cards.academyTakesCards;

  return (
    <>
      <Stack.Screen options={{ title: q.data ? q.data.number : t("mobile.header.invoice") }} />
      <QueryState query={q}>
        {(inv) => {
          const s = INVOICE[inv.status];
          const child = family.data?.children.find((c) => c.athlete.id === inv.athleteId);
          const isPayer = inv.payerUserId === me.user.id;
          const payable = isPayable(inv);
          const overdue = inv.status === "overdue";
          return (
            <Screen onRefresh={() => Promise.all([q.refetch(), family.refetch()])}>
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
                  <Pill label={t(s.labelKey)} tone={s.tone} />
                </View>
                {child ? (
                  <View className="flex-row items-center gap-2">
                    <Avatar
                      role="athlete"
                      firstName={child.athlete.firstName}
                      lastName={child.athlete.lastName}
                      photoUrl={child.athlete.photoUrl}
                      seed={child.athlete.id}
                      avatar={child.athlete.avatar}
                      size="sm"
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

              {payable ? (
                isPayer ? (
                  <View className="gap-2">
                    {cardsReady ? (
                      <Button
                        testID="invoice.pay"
                        size="lg"
                        variant={overdue ? "danger" : "primary"}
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
                    ) : payInBrowser ? (
                      <PayLinkButton
                        amount={inv.amountDue}
                        invoiceId={inv.id}
                        overdue={overdue}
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
