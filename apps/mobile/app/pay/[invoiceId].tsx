import { Trackable, useTrack } from "@academorix/analytics/native";
import { isApiError } from "@academorix/api";
import { useFamily, useInvoice, usePayInvoice } from "@academorix/api/react";
import { formatMoney, type Id } from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import { Button, Radio, Spinner, useToast } from "heroui-native";
import { RadioButtonGroup } from "heroui-native-pro";
import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { paymentMethodLabel } from "@/components/family/money";
import { PaymentMethodRow } from "@/components/family/payment-method-row";
import { ListSkeleton } from "@/components/ui/screen";
import { Title } from "@/components/ui/typography";
import { confirmWithBiometrics } from "@/lib/biometrics";
import { cardPayments } from "@/lib/stripe";

import PaySplit from "../pay-split";

/**
 * F6 — choose a saved method and pay (payer only; the server re-checks D5).
 * A native formSheet route: a HeroUI BottomSheet portal renders beneath
 * screens pushed on the native stack, so sheets over pushed screens are routes.
 */
export default function PayInvoice() {
  // Against a live backend the whole pay flow is `pay-split` (wallet credit first, then a saved
  // card or Stripe's PaymentSheet in test mode, or a clear "card payments aren't set up" note).
  // It reads the same `invoiceId` param. Fixture mode keeps the demo screen below.
  return cardPayments === "demo" ? <DemoPayInvoice /> : <PaySplit />;
}

function DemoPayInvoice() {
  const { invoiceId } = useLocalSearchParams<{ invoiceId: Id<"invoice"> }>();
  const invoice = useInvoice(invoiceId);
  const family = useFamily();
  const pay = usePayInvoice();
  const track = useTrack();
  const { toast } = useToast();
  const methods = family.data?.paymentMethods ?? [];
  const [methodId, setMethodId] = useState("");

  useEffect(() => {
    if (!methodId && methods.length)
      setMethodId(methods.find((m) => m.isDefault)?.id ?? methods[0]!.id);
  }, [methods, methodId]);

  const inv = invoice.data;
  if (!inv) return <ListSkeleton rows={2} />;
  const amount = formatMoney(inv.amountDue);
  const method = methods.find((m) => m.id === methodId);

  const submit = async () => {
    if (!method) return;
    // Face ID (or the passcode) before money moves — skipped only when the person turned it off.
    const auth = await confirmWithBiometrics("payment", `Confirm payment of ${amount}`);
    if (!auth.ok) {
      if (auth.reason !== "cancelled")
        toast.show({
          variant: "danger",
          label: "Couldn't confirm it's you",
          description: "Try again, or use your passcode.",
        });
      return;
    }
    try {
      await pay.mutateAsync({ invoiceId: inv.id, paymentMethodId: method.id });
      track("invoice_paid", {
        invoice_id: inv.id,
        currency: inv.amountDue.currency,
        amount_minor: inv.amountDue.amountMinor,
        method:
          method.brand === "apple_pay" || method.brand === "google_pay" ? method.brand : "card",
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({
        variant: "success",
        label: `Paid ${amount}`,
        description: `${inv.number} · ${paymentMethodLabel(method)}`,
      });
      router.back();
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.show({
        variant: "danger",
        label: "Payment didn't go through",
        description: isApiError(e) || e instanceof Error ? e.message : "Something went wrong.",
      });
    }
  };

  return (
    <ScrollView contentContainerClassName="gap-4 px-5 pb-10 pt-6">
      <View className="gap-1">
        <Title>Pay {amount}</Title>
        <Text className="font-body text-sm text-muted">Invoice {inv.number}</Text>
      </View>
      {methods.length === 0 ? (
        <Text className="font-body text-sm text-foreground">
          No saved payment methods. Add one with the academy to pay in the app.
        </Text>
      ) : (
        <RadioButtonGroup
          value={methodId}
          onValueChange={(v: string) => setMethodId(v)}
          className="gap-2"
        >
          {methods.map((m) => (
            <RadioButtonGroup.Item
              key={m.id}
              value={m.id}
              accessibilityLabel={paymentMethodLabel(m)}
            >
              <RadioButtonGroup.ItemContent>
                <PaymentMethodRow method={m} />
              </RadioButtonGroup.ItemContent>
              <Radio />
            </RadioButtonGroup.Item>
          ))}
        </RadioButtonGroup>
      )}
      <Trackable props={{ target: "pay.invoice", area: "pay_sheet" }}>
        <Button
          size="lg"
          isDisabled={!method || pay.isPending}
          onPress={() => void submit()}
          accessibilityLabel={`Pay ${amount}`}
        >
          {pay.isPending ? <Spinner size="sm" color="default" /> : null}
          <Button.Label className="font-body-semibold">
            {pay.isPending ? "Paying…" : `Pay ${amount}`}
          </Button.Label>
        </Button>
      </Trackable>
    </ScrollView>
  );
}
