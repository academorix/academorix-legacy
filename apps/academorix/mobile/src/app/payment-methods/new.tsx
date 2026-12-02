import { useCreateCardSetup } from "@academorix/api/react";
import { useQueryClient } from "@tanstack/react-query";
import * as Haptics from "@/src/functions/haptics.function";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { Lock, ShieldCheck } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import {
  CARD_FAILURE_COPY,
  type CardFailure,
  cardFailureOf,
} from "@/src/components/commerce/card-failure-model";
import { toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import { Callout } from "@/src/components/safety/callout";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { heroPressAnimation } from "@/src/components/ui/press";
import { ProductLockup } from "@/src/components/ui/product-lockup";
import { Rise } from "@/src/components/ui/rise";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { Title } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n, useTn } from "@/src/components/i18n/i18n";
import { useReducedMotion } from "@/src/components/motion/motion";
import { saveCardWithSheet } from "@/src/functions/stripe.function";
import { useCardPayments } from "@/src/components/stripe-provider/stripe-provider";
import { verticalScrollProps } from "@/src/functions/scroll.function";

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
  const { t } = useI18n();
  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-5 px-5 pb-10 pt-6">
      <ToneGlow testID="addCard.glow" height={220} />
      <Rise index={0}>
        <Title>{t("mobile.payments.addCard.title")}</Title>
      </Rise>
      <Rise index={1}>
        <Callout
          tone="info"
          title={t("mobile.payments.addCard.notSetUpTitle")}
          icon={ShieldCheck}
          testID="addCard.notSetUp"
        >
          {t("mobile.payments.addCard.notSetUpBody")}
        </Callout>
      </Rise>
    </ScrollView>
  );
}

/**
 * Save a card with Stripe's SetupIntent PaymentSheet (test mode): `createCardSetup` returns the
 * client secret, the sheet confirms it with Stripe directly, and the signed webhook then saves
 * the card on our side, so the list is refreshed a few times afterwards.
 */
function AddCardWithSheet() {
  const { t } = useI18n();
  const tn = useTn();
  const setup = useCreateCardSetup();
  const { key: publishableKey, wallet } = useCardPayments();
  const qc = useQueryClient();
  const { toast } = useToast();
  const reduced = useReducedMotion();
  const online = useIsOnline();
  const [busy, setBusy] = useState(false);
  // Saving failed: said on the screen (not only in a toast) with the way on, worded from the
  // sheet's error code so only a real refusal says the provider refused the card (ACA-1891).
  const [failure, setFailure] = useState<CardFailure | null>(null);

  const start = async () => {
    setBusy(true);
    setFailure(null);
    try {
      const intent = await setup.mutateAsync({});
      if (intent.provider === "fake") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        toast.show({
          variant: "danger",
          label: t("mobile.payments.addCard.noKeyTitle"),
          description: t("mobile.payments.addCard.noKeyBody"),
        });
        return;
      }
      const done = await saveCardWithSheet(intent.clientSecret, {
        publishableKey,
        wallet,
        stripeAccountId: intent.stripeAccountId,
      });
      if (!done.ok) {
        if (!done.cancelled) {
          setFailure(cardFailureOf(done));
          toastFailure(toast, t("mobile.payments.addCard.saveFailed"), new Error(done.message));
        }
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

  const title = t("mobile.payments.addCard.title");
  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-5 px-5 pb-10 pt-6">
      <ToneGlow testID="addCard.glow" height={220} />
      <Rise index={0} className="gap-1">
        <Title>{title}</Title>
        <Text className="font-body text-sm text-muted">
          {t("mobile.payments.addCard.subtitle")}
        </Text>
      </Rise>
      {failure !== null ? (
        <Rise index={0}>
          <Callout
            tone="danger"
            role="alert"
            title={t(CARD_FAILURE_COPY[failure].title)}
            testID="addCard.refused"
          >
            {/* The provider's own message goes in the toast; setup errors are never printed here. */}
            {t(CARD_FAILURE_COPY[failure].body)}
          </Callout>
        </Rise>
      ) : null}
      <Rise index={1}>
        <Callout
          tone="info"
          title={t("mobile.payments.addCard.testModeTitle")}
          icon={ShieldCheck}
          testID="addCard.testMode"
        >
          {t("mobile.payments.addCard.testModeBody")}
        </Callout>
      </Rise>
      <Rise index={2} className="gap-3">
        <Button
          testID="addCard.open"
          size="lg"
          animation={heroPressAnimation(reduced)}
          isDisabled={busy || !online}
          onPress={() => void start()}
          accessibilityLabel={failure !== null ? t("mobile.payments.addCard.tryAgain") : title}
        >
          {busy ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {busy
              ? t("mobile.payments.addCard.opening")
              : failure !== null
                ? t("mobile.payments.addCard.tryAgain")
                : title}
          </Button.Label>
        </Button>
        {online ? null : (
          <Text
            testID="addCard.offline"
            accessibilityLiveRegion="polite"
            className="px-1 font-body text-sm text-muted"
          >
            {t("mobile.offline.payNeedsConnection")}
          </Text>
        )}
        <View className="flex-row items-center gap-2 px-1">
          <Icon as={Lock} size={14} color="muted" />
          <Text className="flex-1 font-body text-xs text-muted">
            {tn("mobile.paymentMethods.privacy")}
          </Text>
        </View>
      </Rise>
      <ProductLockup product="pay" testID="addCard.lockup" />
    </ScrollView>
  );
}
