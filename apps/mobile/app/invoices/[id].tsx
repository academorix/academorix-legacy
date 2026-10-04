import { useFamily, useInvoice } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { formatMoney } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { Fragment } from "react";
import { Text, View } from "react-native";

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
import { useCardPayments } from "@/lib/stripe-provider";

/** F6 — one child's invoice: lines, totals, and (payer only) pay with a saved method. */
export default function InvoiceDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me } = useSignedIn();
  const q = useInvoice(id as Id<"invoice">);
  const family = useFamily();
  // No card payments (no Stripe test key, or the academy doesn't take cards): no Pay button —
  // the family pays the academy directly and the academy records it.
  const cardsReady = useCardPayments().state === "ready";

  return (
    <>
      <Stack.Screen options={{ title: q.data ? q.data.number : "Invoice" }} />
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
                    <Eyebrow>{payable ? "Amount due" : "Total"}</Eyebrow>
                    <DisplayNum className="text-5xl leading-[48px]">
                      {formatMoney(payable ? inv.amountDue : inv.total)}
                    </DisplayNum>
                  </View>
                  <Pill label={s.label} tone={s.tone} />
                </View>
                {child ? (
                  <View className="flex-row items-center gap-2">
                    <Avatar
                      firstName={child.athlete.firstName}
                      lastName={child.athlete.lastName}
                      photoUrl={child.athlete.photoUrl}
                      seed={child.athlete.id}
                      size="sm"
                    />
                    <Text className="font-body-medium text-sm text-foreground">
                      {child.athlete.firstName} {child.athlete.lastName}
                    </Text>
                  </View>
                ) : null}
                <View className="gap-1">
                  <Row label="Invoice" value={inv.number} />
                  <Row label="Issued" value={shortDate(inv.issuedOn)} />
                  <Row
                    label="Due"
                    value={shortDate(inv.dueOn)}
                    tone={overdue ? "danger" : undefined}
                  />
                </View>
              </Card>

              <Section title="Details">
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
                  <Row label="Subtotal" value={formatMoney(inv.subtotal)} />
                  {inv.discount.amountMinor > 0 ? (
                    <Row label="Discount" value={`−${formatMoney(inv.discount)}`} tone="success" />
                  ) : null}
                  <Row label="Tax" value={formatMoney(inv.tax)} />
                  <View className="h-px bg-border" />
                  <Row label="Total" value={formatMoney(inv.total)} strong />
                  {inv.amountDue.amountMinor !== inv.total.amountMinor ? (
                    <Row label="Amount due" value={formatMoney(inv.amountDue)} strong />
                  ) : null}
                </Card>
              </Section>

              {payable ? (
                isPayer ? (
                  <View className="gap-2">
                    {cardsReady ? (
                      <Button
                        size="lg"
                        variant={overdue ? "danger" : "primary"}
                        onPress={() =>
                          router.push({
                            pathname: "/pay/[invoiceId]",
                            params: { invoiceId: inv.id },
                          })
                        }
                        accessibilityLabel={`Pay ${formatMoney(inv.amountDue)}`}
                      >
                        <Button.Label className="font-body-semibold">
                          Pay {formatMoney(inv.amountDue)}
                        </Button.Label>
                      </Button>
                    ) : (
                      <PayOfflineNote what="invoice" />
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
                      Only the designated payer can pay this invoice.
                    </Text>
                  </Card>
                )
              ) : null}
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
