import { usePaymentQuote, usePayWithSplit } from "@academorix/api/react";
import { useQueryClient } from "@tanstack/react-query";
import {
  describeMethod,
  formatMoney,
  isCardExpired,
  money,
  toIsoDate,
  type Id,
  type OrderId,
} from "@academorix/domain";
import { router, useLocalSearchParams } from "expo-router";
import { Button, FieldError, Input, Label, Radio, TextField, useToast } from "heroui-native";
import { RadioButtonGroup } from "heroui-native-pro";
import { Wallet } from "lucide-react-native";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";

import { halfOf, minorToInput, parseMinor } from "@/components/commerce/amount";
import { ChoiceChip } from "@/components/commerce/choice-chip";
import { toastFailure, toastSuccess } from "@/components/commerce/feedback";
import { PaymentMethodRow } from "@/components/family/payment-method-row";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { ListSkeleton } from "@/components/ui/screen";
import { Card } from "@/components/ui/section";
import { Title } from "@/components/ui/typography";
import { Callout } from "@/components/safety/callout";
import { confirmWithBiometrics } from "@/lib/biometrics";
import { payWithSheet } from "@/lib/stripe";
import { useCardPayments } from "@/lib/stripe-provider";
import { verticalScrollProps } from "@/lib/scroll";

const NEW_CARD = "__new";

/**
 * Pay an order or invoice with wallet credit first and the rest on a saved card (payer only;
 * the server re-checks). The wallet amount is integer minor units in state — quick picks or a
 * typed amount parsed with integer math. A native formSheet route.
 */
export default function PaySplit() {
  const cardPayments = useCardPayments().state;
  const params = useLocalSearchParams<{ orderId?: string; invoiceId?: string }>();
  const target = params.orderId
    ? { orderId: params.orderId as OrderId }
    : params.invoiceId
      ? { invoiceId: params.invoiceId as Id<"invoice"> }
      : null;
  const quote = usePaymentQuote(target);
  const pay = usePayWithSplit();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [sheetBusy, setSheetBusy] = useState(false);
  const [walletMinor, setWalletMinor] = useState<number | null>(null);
  const [walletText, setWalletText] = useState("");
  const [methodId, setMethodId] = useState("");

  const qd = quote.data;
  const today = toIsoDate(new Date());
  const methods = (qd?.methods ?? []).filter((m) => !isCardExpired(m, today));

  // Default: use as much credit as possible; the default card for the rest.
  useEffect(() => {
    if (!qd) return;
    if (walletMinor === null) {
      setWalletMinor(qd.maxFromWallet.amountMinor);
      setWalletText(minorToInput(qd.maxFromWallet.amountMinor, qd.amountDue.currency));
    }
    if (!methodId && methods.length) {
      const def = methods.find((m) => m.id === qd.defaultMethodId) ?? methods[0]!;
      setMethodId(def.id);
    }
  }, [qd, walletMinor, methodId, methods]);

  if (!target) return <Text className="p-6 font-body text-muted">Nothing to pay.</Text>;
  if (!qd || walletMinor === null) return <ListSkeleton rows={3} />;

  const currency = qd.amountDue.currency;
  const max = qd.maxFromWallet.amountMinor;
  const due = qd.amountDue.amountMinor;
  const typed = parseMinor(walletText, currency);
  const inputProblem =
    typed === null
      ? "Enter an amount like 25.00"
      : typed > max
        ? `You can use up to ${formatMoney(qd.maxFromWallet)}`
        : null;
  const fromWallet = inputProblem ? walletMinor : (typed ?? 0);
  const onCard = due - fromWallet;
  const method = methods.find((m) => m.id === methodId) ?? null;
  const needsCard = onCard > 0;
  // Stripe ready: a card can always be entered in the sheet (no saved card needed). Not set up
  // (a live backend without a Stripe test key): the card part can't be paid at all.
  const sheet = cardPayments === "ready" && (!method || methodId === NEW_CARD);
  const cardOff = cardPayments === "not_set_up" && needsCard;
  const blocked =
    !!inputProblem || (needsCard && !method && cardPayments !== "ready") || cardOff || due <= 0;

  const pick = (minor: number) => {
    setWalletMinor(minor);
    setWalletText(minorToInput(minor, currency));
  };

  const walletStr = formatMoney(money(fromWallet, currency));
  const cardStr = formatMoney(money(onCard, currency));
  const breakdown = [
    fromWallet > 0 ? `${walletStr} from wallet` : null,
    needsCard ? `${cardStr} on ${method ? describeMethod(method) : "a card"}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const submit = async () => {
    if (blocked) return;
    const auth = await confirmWithBiometrics("payment", `Confirm payment: ${breakdown}`);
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
      const r = await pay.mutateAsync({
        ...target,
        walletMinor: fromWallet,
        paymentMethodId: needsCard && !sheet ? (method?.id ?? null) : null,
      });
      // The card part with no saved card: Stripe's PaymentSheet confirms the PaymentIntent the
      // server created; the signed webhook then settles the invoice (test mode).
      const secret = r.paymentIntent?.clientSecret;
      if (secret && cardPayments === "ready") {
        setSheetBusy(true);
        const done = await payWithSheet(secret);
        setSheetBusy(false);
        if (!done.ok) {
          if (!done.cancelled)
            toastFailure(toast, "Card payment didn't go through", new Error(done.message));
          else
            toast.show({
              variant: "danger",
              label: "Payment not completed",
              description: "The card part is still due. Open the invoice to try again.",
            });
          return;
        }
        // The webhook settles asynchronously: refresh now and again shortly.
        const refresh = () =>
          Promise.all(
            ["commerce", "invoices", "invoice", "family", "notifications"].map((k) =>
              qc.invalidateQueries({ queryKey: [k] }),
            ),
          );
        void refresh();
        setTimeout(() => void refresh(), 2500);
      }
      toastSuccess(
        toast,
        `Paid ${formatMoney(qd.amountDue)}`,
        `${breakdown}. Wallet balance ${formatMoney(r.walletBalance)}.`,
      );
      router.back();
    } catch (e) {
      toastFailure(toast, "Payment didn't go through", e);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1"
    >
      <ScrollView
        {...verticalScrollProps()}
        contentContainerClassName="gap-5 px-5 pb-10 pt-6"
        keyboardShouldPersistTaps="handled"
      >
        <View className="gap-1">
          <Title>Pay {formatMoney(qd.amountDue)}</Title>
          <Text className="font-body text-sm text-muted">
            {max > 0
              ? `You have ${formatMoney(qd.walletUsable)} wallet credit to use.`
              : "No wallet credit to use — this goes on your card."}
          </Text>
        </View>

        {max > 0 ? (
          <View className="gap-3">
            <View
              className="flex-row flex-wrap gap-2"
              accessibilityRole="radiogroup"
              accessibilityLabel="Wallet credit to use"
            >
              <ChoiceChip label="No credit" selected={fromWallet === 0} onPress={() => pick(0)} />
              {halfOf(max) > 0 && halfOf(max) !== max ? (
                <ChoiceChip
                  label={`Half · ${formatMoney(money(halfOf(max), currency))}`}
                  selected={fromWallet === halfOf(max)}
                  onPress={() => pick(halfOf(max))}
                />
              ) : null}
              <ChoiceChip
                label={`${max === due ? "All of it" : "All credit"} · ${formatMoney(qd.maxFromWallet)}`}
                selected={fromWallet === max}
                onPress={() => pick(max)}
              />
            </View>
            <TextField isInvalid={!!inputProblem}>
              <Label>From wallet ({currency})</Label>
              <Input
                value={walletText}
                onChangeText={(t) => {
                  setWalletText(t);
                  const v = parseMinor(t, currency);
                  if (v !== null && v <= max) setWalletMinor(v);
                }}
                keyboardType="decimal-pad"
                accessibilityLabel={`Wallet credit to use, up to ${formatMoney(qd.maxFromWallet)}`}
              />
              {inputProblem ? <FieldError>{inputProblem}</FieldError> : null}
            </TextField>
          </View>
        ) : null}

        {cardOff ? (
          <Callout tone="info" title="Card payments aren't set up">
            This app build can&apos;t take card payments yet. Use wallet credit for the full amount,
            or pay the academy directly (bank transfer or cash) and ask them to record it.
          </Callout>
        ) : needsCard ? (
          methods.length === 0 && cardPayments !== "ready" ? (
            <Card className="gap-2">
              <Text className="font-body text-sm text-foreground">
                Add a card to pay the remaining {cardStr}.
              </Text>
              <Button variant="secondary" onPress={() => router.push("/payment-methods/new")}>
                <Button.Label className="font-body-semibold">Add a card</Button.Label>
              </Button>
            </Card>
          ) : (
            <View className="gap-2">
              <Text className="font-body-semibold text-sm text-foreground">Card for the rest</Text>
              <RadioButtonGroup
                value={methodId}
                onValueChange={(v: string) => setMethodId(v)}
                className="gap-2"
              >
                {methods.map((m) => (
                  <RadioButtonGroup.Item
                    key={m.id}
                    value={m.id}
                    accessibilityLabel={describeMethod(m)}
                  >
                    <RadioButtonGroup.ItemContent>
                      <PaymentMethodRow method={m} />
                    </RadioButtonGroup.ItemContent>
                    <Radio />
                  </RadioButtonGroup.Item>
                ))}
                {cardPayments === "ready" ? (
                  <RadioButtonGroup.Item value={NEW_CARD} accessibilityLabel="Use a new card">
                    <RadioButtonGroup.ItemContent>
                      <Text className="font-body-medium text-sm text-foreground">
                        Use a new card
                      </Text>
                      <Text className="font-body text-xs text-muted">
                        Stripe&apos;s secure sheet opens when you pay (test mode)
                      </Text>
                    </RadioButtonGroup.ItemContent>
                    <Radio />
                  </RadioButtonGroup.Item>
                ) : null}
              </RadioButtonGroup>
            </View>
          )
        ) : null}

        <Card className="flex-row items-center gap-3">
          <Icon as={Wallet} size={20} color="muted" />
          <Text
            className="flex-1 font-body-semibold text-sm text-foreground"
            accessibilityLiveRegion="polite"
          >
            {breakdown || "Nothing to pay"}
          </Text>
        </Card>

        <Button
          size="lg"
          isDisabled={blocked || pay.isPending || sheetBusy}
          onPress={() => void submit()}
          accessibilityLabel={`Pay ${formatMoney(qd.amountDue)}: ${breakdown}`}
        >
          {pay.isPending || sheetBusy ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {pay.isPending || sheetBusy ? "Paying…" : `Pay ${formatMoney(qd.amountDue)}`}
          </Button.Label>
        </Button>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
