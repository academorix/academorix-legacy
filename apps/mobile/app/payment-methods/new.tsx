import { useCreateCardSetup } from "@academorix/api/react";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { Button, useToast } from "heroui-native";
import { ShieldCheck } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { toastFailure, toastSuccess } from "@/components/commerce/feedback";
import { Callout } from "@/components/safety/callout";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Title } from "@/components/ui/typography";
import { saveCardWithSheet } from "@/lib/stripe";
import { useCardPayments } from "@/lib/stripe-provider";
import { verticalScrollProps } from "@/lib/scroll";

/**
 * Add a card. With a Stripe TEST publishable key configured (`EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY`)
 * this is Stripe's SetupIntent PaymentSheet: number and CVC stay inside Stripe's SDK. Without
 * the key, card payments are off and the screen says so — a card is never faked.
 */
export default function AddCard() {
  return useCardPayments().state === "ready" ? <AddCardWithSheet /> : <CardsNotSetUp />;
}

/** A live backend but no Stripe test key in this build: say so, never fake a card. */
function CardsNotSetUp() {
  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-5 px-5 pb-10 pt-6">
      <Title>Add a card</Title>
      <Callout tone="info" title="Card payments aren't set up" icon={ShieldCheck}>
        This app build can&apos;t save cards yet. Your academy can still take bank-transfer or cash
        payments and record them on your invoices.
      </Callout>
    </ScrollView>
  );
}

/**
 * Save a card with Stripe's SetupIntent PaymentSheet (test mode): `createCardSetup` returns the
 * client secret, the sheet confirms it with Stripe directly, and the signed webhook then saves
 * the card on our side, so the list is refreshed a few times afterwards.
 */
function AddCardWithSheet() {
  const setup = useCreateCardSetup();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  const start = async () => {
    setBusy(true);
    try {
      const intent = await setup.mutateAsync({});
      if (intent.provider === "fake") {
        toast.show({
          variant: "danger",
          label: "This backend has no Stripe key",
          description: "Card saving needs the backend's Stripe test key.",
        });
        return;
      }
      const done = await saveCardWithSheet(intent.clientSecret);
      if (!done.ok) {
        if (!done.cancelled) toastFailure(toast, "Couldn't save the card", new Error(done.message));
        return;
      }
      const refresh = () =>
        Promise.all(
          ["commerce", "family", "invoices"].map((k) => qc.invalidateQueries({ queryKey: [k] })),
        );
      void refresh();
      for (const ms of [1500, 4000]) setTimeout(() => void refresh(), ms);
      toastSuccess(toast, "Card saved", "It appears in your list in a moment.");
      router.back();
    } catch (e) {
      toastFailure(toast, "Couldn't start card setup", e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-5 px-5 pb-10 pt-6">
      <View className="gap-1">
        <Title>Add a card</Title>
        <Text className="font-body text-sm text-muted">
          Pay invoices in a tap, or turn on autopay.
        </Text>
      </View>
      <Callout tone="info" title="Stripe test mode" icon={ShieldCheck}>
        Your card number and security code go straight to Stripe and never reach the academy. Use
        4242 4242 4242 4242 with any future date and CVC.
      </Callout>
      <Button
        size="lg"
        isDisabled={busy}
        onPress={() => void start()}
        accessibilityLabel="Add a card"
      >
        {busy ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">
          {busy ? "Opening…" : "Add a card"}
        </Button.Label>
      </Button>
    </ScrollView>
  );
}
