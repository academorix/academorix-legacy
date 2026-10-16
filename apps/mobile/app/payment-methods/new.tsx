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
import { useI18n } from "@/lib/i18n";
import { saveCardWithSheet } from "@/lib/stripe";
import { useCardPayments } from "@/lib/stripe-provider";
import { verticalScrollProps } from "@/lib/scroll";

/**
 * Add a card. With a usable Stripe publishable key (a test key, or a live key in a production
 * build) this is Stripe's SetupIntent PaymentSheet, with Apple Pay / Google Pay when the academy's
 * account is active: number and CVC stay inside Stripe's SDK. Without a key, card payments are
 * off and the screen says so — a card is never faked.
 */
export default function AddCard() {
  return useCardPayments().state === "ready" ? <AddCardWithSheet /> : <CardsNotSetUp />;
}

/** A live backend but no Stripe test key in this build: say so, never fake a card. */
function CardsNotSetUp() {
  const { t } = useI18n();
  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-5 px-5 pb-10 pt-6">
      <Title>{t("mobile.payments.addCard.title")}</Title>
      <Callout tone="info" title={t("mobile.payments.addCard.notSetUpTitle")} icon={ShieldCheck}>
        {t("mobile.payments.addCard.notSetUpBody")}
      </Callout>
    </ScrollView>
  );
}

/**
 * Save a card with Stripe's SetupIntent PaymentSheet: `createCardSetup` returns the
 * client secret, the sheet confirms it with Stripe directly, and the signed webhook then saves
 * the card on our side, so the list is refreshed a few times afterwards.
 */
function AddCardWithSheet() {
  const { t } = useI18n();
  const setup = useCreateCardSetup();
  const { key: publishableKey, live, currency } = useCardPayments();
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
          label: t("mobile.payments.addCard.noKeyTitle"),
          description: t("mobile.payments.addCard.noKeyBody"),
        });
        return;
      }
      const done = await saveCardWithSheet(intent.clientSecret, {
        publishableKey,
        stripeAccountId: intent.stripeAccountId,
        merchantCountryCode: intent.merchantCountryCode,
        currency,
        live,
      });
      if (!done.ok) {
        if (!done.cancelled)
          toastFailure(toast, t("mobile.payments.addCard.saveFailed"), new Error(done.message));
        return;
      }
      const refresh = () =>
        Promise.all(
          ["commerce", "family", "invoices"].map((k) => qc.invalidateQueries({ queryKey: [k] })),
        );
      void refresh();
      for (const ms of [1500, 4000]) setTimeout(() => void refresh(), ms);
      toastSuccess(
        toast,
        t("mobile.payments.addCard.saved"),
        t("mobile.payments.addCard.savedBody"),
      );
      router.back();
    } catch (e) {
      toastFailure(toast, t("mobile.payments.addCard.startFailed"), e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-5 px-5 pb-10 pt-6">
      <View className="gap-1">
        <Title>{t("mobile.payments.addCard.title")}</Title>
        <Text className="font-body text-sm text-muted">
          {t("mobile.payments.addCard.subtitle")}
        </Text>
      </View>
      {live ? (
        <Callout tone="info" title={t("mobile.payments.addCard.secureTitle")} icon={ShieldCheck}>
          {t("mobile.payments.addCard.secureBody")}
        </Callout>
      ) : (
        <Callout tone="info" title={t("mobile.payments.addCard.testModeTitle")} icon={ShieldCheck}>
          {t("mobile.payments.addCard.testModeBody")}
        </Callout>
      )}
      <Button
        size="lg"
        isDisabled={busy}
        onPress={() => void start()}
        accessibilityLabel={t("mobile.payments.addCard.title")}
      >
        {busy ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">
          {busy ? t("mobile.payments.addCard.opening") : t("mobile.payments.addCard.title")}
        </Button.Label>
      </Button>
    </ScrollView>
  );
}
