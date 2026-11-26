import { useCreateCardSetup } from "@academorix/api/react";
import { useQueryClient } from "@tanstack/react-query";
import * as Haptics from "@/lib/haptics";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { Lock, ShieldCheck } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { toastFailure, toastSuccess } from "@/components/commerce/feedback";
import { Callout } from "@/components/safety/callout";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { heroPressAnimation } from "@/components/ui/press";
import { ProductLockup } from "@/components/ui/product-lockup";
import { Rise } from "@/components/ui/rise";
import { ToneGlow } from "@/components/ui/tone-glow";
import { Title } from "@/components/ui/typography";
import { useIsOnline } from "@/lib/connectivity";
import { useI18n } from "@/lib/i18n";
import { useReducedMotion } from "@/lib/motion";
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
  const setup = useCreateCardSetup();
  const { key: publishableKey, wallet } = useCardPayments();
  const qc = useQueryClient();
  const { toast } = useToast();
  const reduced = useReducedMotion();
  const online = useIsOnline();
  const [busy, setBusy] = useState(false);
  // The provider refused the card: said on the screen (not only in a toast) with the way on.
  const [refused, setRefused] = useState<string | null>(null);
  // The card form itself never opened: nothing was refused, so the words say so.
  const [notOpened, setNotOpened] = useState(false);

  const start = async () => {
    setBusy(true);
    setRefused(null);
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
          setRefused(done.message);
          setNotOpened(done.opened === false);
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
      {refused !== null ? (
        <Rise index={0}>
          <Callout
            tone="danger"
            role="alert"
            title={t(
              notOpened
                ? "mobile.payments.addCard.notOpenedTitle"
                : "mobile.payments.addCard.refusedTitle",
            )}
            testID="addCard.refused"
          >
            {/* The provider's own message goes in the toast; setup errors are never printed here. */}
            {t(
              notOpened
                ? "mobile.payments.addCard.notOpenedBody"
                : "mobile.payments.addCard.refusedBody",
            )}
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
          accessibilityLabel={refused !== null ? t("mobile.payments.addCard.tryAgain") : title}
        >
          {busy ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {busy
              ? t("mobile.payments.addCard.opening")
              : refused !== null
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
            {t("mobile.paymentMethods.privacy")}
          </Text>
        </View>
      </Rise>
      <ProductLockup product="pay" testID="addCard.lockup" />
    </ScrollView>
  );
}
