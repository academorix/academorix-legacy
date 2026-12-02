import {
  useRemovePaymentMethod,
  useSavedPaymentMethods,
  useSetAutopay,
  useSetDefaultPaymentMethod,
} from "@academorix/api/react";
import {
  describeMethod,
  isCardExpired,
  isCardExpiringSoon,
  type SavedPaymentMethod,
} from "@academorix/domain";
import { router, Stack } from "expo-router";
import { Button } from "heroui-native";
import { CreditCard, Lock, Plus } from "lucide-react-native";
import { Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import { paymentMethodExpiry } from "@/src/components/family/money";
import { MethodTile } from "@/src/components/family/payment-method-row";
import { headerAction } from "@/src/components/header-toolbar/header-toolbar";
import { anyCardExpired, cardToday } from "@/src/components/commerce/card-expiry-model";
import { useNow } from "@/src/components/coach/use-now";
import { Callout } from "@/src/components/safety/callout";
import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { MorphConfirmButton } from "@/src/components/ui/morph-confirm-button";
import { Pill } from "@/src/components/ui/pill";
import { heroPressAnimation } from "@/src/components/ui/press";
import { ProductLockup } from "@/src/components/ui/product-lockup";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { SwitchRow } from "@/src/components/ui/switch-row";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n, useTn } from "@/src/components/i18n/i18n";
import { useReducedMotion } from "@/src/components/motion/motion";

/**
 * Saved cards — brand, last 4 and expiry only (the provider holds the card). One default,
 * one autopay card; set default, toggle autopay, remove, add. The server re-checks every rule
 * (expired cards can't be default/autopay, a card funding a plan can't be removed).
 * A quiet tone pool opens the screen, each card is its own block that rises in order, an expired
 * card is called out above the list, Add a card is the one accent action, and the "Pay by
 * Academorix" lockup closes the screen once. No amount is shown here.
 */
export default function PaymentMethods() {
  const { t } = useI18n();
  const tn = useTn();
  const reduced = useReducedMotion();
  const q = useSavedPaymentMethods();
  const online = useIsOnline();
  // One date for the callout and every card's pills, kept fresh by the clock (checked each minute,
  // so a card that expires at midnight or on pull to refresh is read against the new day).
  const now = useNow(60_000);
  const today = cardToday(now);
  return (
    <>
      <Stack.Screen
        options={{
          title: t("mobile.header.paymentMethods"),
        }}
      />
      <Stack.Toolbar placement="right">
        {headerAction({
          sf: "plus",
          icon: Plus,
          label: t("mobile.header.addCard"),
          onPress: () => router.push("/payment-methods/new"),
        })}
      </Stack.Toolbar>
      <QueryState query={q} title={t("mobile.queryState.title.paymentMethods")}>
        {(methods) => {
          const anyExpired = anyCardExpired(methods, today);
          return (
            <Screen onRefresh={() => q.refetch()}>
              <ToneGlow testID="paymentMethods.glow" height={240} />
              {methods.length === 0 ? (
                <Empty
                  icon={CreditCard}
                  title={t("mobile.paymentMethods.emptyTitle")}
                  description={t("mobile.paymentMethods.emptyDesc")}
                  actionLabel={t("mobile.header.addCard")}
                  actionTestID="paymentMethods.add"
                  onAction={() => router.push("/payment-methods/new")}
                />
              ) : (
                <>
                  {anyExpired ? (
                    <Rise index={0}>
                      <Callout
                        tone="warning"
                        title={t("mobile.paymentMethods.expiredTitle")}
                        testID="paymentMethods.expiredNote"
                      >
                        {t("mobile.paymentMethods.expiredBody")}
                      </Callout>
                    </Rise>
                  ) : null}
                  {online ? null : (
                    <Text
                      testID="paymentMethods.offline"
                      accessibilityLiveRegion="polite"
                      className="px-1 font-body text-sm text-muted"
                    >
                      {t("mobile.offline.payNeedsConnection")}
                    </Text>
                  )}
                  <Section title={t("mobile.paymentMethods.saved")}>
                    {methods.map((m, i) => (
                      <Rise key={m.id} index={i + (anyExpired ? 1 : 0)}>
                        <MethodItem method={m} today={today} />
                      </Rise>
                    ))}
                    <Text className="px-1 font-body text-xs text-muted">
                      {t("mobile.paymentMethods.autopayNote")}
                    </Text>
                  </Section>
                  <Button
                    testID="paymentMethods.add"
                    variant="primary"
                    animation={heroPressAnimation(reduced)}
                    onPress={() => router.push("/payment-methods/new")}
                    accessibilityLabel={t("mobile.header.addCard")}
                  >
                    <Icon as={Plus} size={18} color="accent-foreground" />
                    <Button.Label className="font-body-semibold">
                      {t("mobile.header.addCard")}
                    </Button.Label>
                  </Button>
                </>
              )}
              <View className="flex-row items-center gap-2 px-1">
                <Icon as={Lock} size={14} color="muted" />
                <Text className="flex-1 font-body text-xs text-muted">
                  {tn("mobile.paymentMethods.privacy")}
                </Text>
              </View>
              <ProductLockup product="pay" testID="paymentMethods.lockup" />
            </Screen>
          );
        }}
      </QueryState>
    </>
  );
}

function MethodItem({ method: m, today }: { method: SavedPaymentMethod; today: string }) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const { toast } = useToast();
  const setDefault = useSetDefaultPaymentMethod();
  const setAutopay = useSetAutopay();
  const remove = useRemovePaymentMethod();
  const online = useIsOnline();
  const expired = isCardExpired(m, today);
  const soon = isCardExpiringSoon(m, today);
  const wallet = m.brand === "apple_pay" || m.brand === "google_pay";
  const label = describeMethod(m);
  const expiry = paymentMethodExpiry(m, expired);
  // Offline locks every change here: nothing on this screen is queued for later.
  const busy = setDefault.isPending || setAutopay.isPending || remove.isPending || !online;

  const makeDefault = async () => {
    try {
      await setDefault.mutateAsync({ paymentMethodId: m.id });
      toastSuccess(toast, t("mobile.paymentMethods.defaultUpdated"), label);
    } catch (e) {
      toastFailure(toast, t("mobile.paymentMethods.defaultFailed"), e);
    }
  };
  const toggleAutopay = async (enabled: boolean) => {
    try {
      await setAutopay.mutateAsync({ paymentMethodId: m.id, enabled });
      toastSuccess(
        toast,
        enabled ? t("mobile.paymentMethods.autopayOn") : t("mobile.paymentMethods.autopayOff"),
        label,
      );
    } catch (e) {
      toastFailure(toast, t("mobile.paymentMethods.autopayFailed"), e);
    }
  };
  const doRemove = () =>
    void remove
      .mutateAsync({ paymentMethodId: m.id })
      .then(() => toastSuccess(toast, t("mobile.paymentMethods.cardRemoved"), label))
      .catch((e: unknown) => toastFailure(toast, t("mobile.paymentMethods.removeFailed"), e));

  return (
    <View testID={`paymentMethods.card.${m.id}`}>
      <Card className="gap-3">
        <View className="flex-row items-center gap-3">
          <MethodTile wallet={wallet} expired={expired} />
          <View className="min-w-0 flex-1 gap-0.5">
            <Text className="font-body-semibold text-base text-foreground">{label}</Text>
            {expiry ? (
              <Text className={`font-body text-xs ${expired ? "text-danger" : "text-muted"}`}>
                {expiry}
              </Text>
            ) : null}
          </View>
        </View>
        {m.isDefault || expired || soon ? (
          <View className="flex-row flex-wrap gap-1.5">
            {m.isDefault ? (
              <Pill label={t("mobile.paymentMethods.default")} tone="accent" rowHeight />
            ) : null}
            {expired ? (
              <Pill label={t("mobile.labels.state.expired")} tone="danger" rowHeight />
            ) : soon ? (
              <Pill label={t("mobile.paymentMethods.expiringSoon")} tone="warning" rowHeight />
            ) : null}
          </View>
        ) : null}

        <SwitchRow
          variant="plain"
          titleClassName="font-body-medium text-sm text-foreground"
          title={t("mobile.paymentMethods.autopay")}
          description={
            expired
              ? t("mobile.paymentMethods.autopayExpired")
              : m.autopay
                ? t("mobile.paymentMethods.autopayOnNote")
                : t("mobile.paymentMethods.off")
          }
          switchTestID={`paymentMethods.autopay.${m.id}`}
          selected={m.autopay}
          disabled={busy || (expired && !m.autopay)}
          onSelectedChange={(v) => void toggleAutopay(v)}
          accessibilityLabel={t("mobile.paymentMethods.autopayA11y", { label })}
        />

        <View className="flex-row gap-2">
          {!m.isDefault ? (
            <Button
              testID={`paymentMethods.makeDefault.${m.id}`}
              size="sm"
              variant="secondary"
              className="min-h-11"
              animation={heroPressAnimation(reduced)}
              isDisabled={busy || expired}
              onPress={() => void makeDefault()}
              accessibilityLabel={t("mobile.paymentMethods.makeDefaultA11y", { label })}
            >
              <Button.Label className="font-body-semibold">
                {t("mobile.paymentMethods.makeDefault")}
              </Button.Label>
            </Button>
          ) : null}
          <MorphConfirmButton
            testID={`paymentMethods.remove.${m.id}`}
            direction="top-end"
            isDisabled={busy}
            label={t("mobile.paymentMethods.remove")}
            accessibilityLabel={t("mobile.paymentMethods.removeA11y", { label })}
            prompt={`${t("mobile.paymentMethods.removeTitle", { label })} ${
              m.autopay
                ? t("mobile.paymentMethods.removeAutopayBody")
                : t("mobile.paymentMethods.removeBody")
            }`}
            confirmLabel={t("mobile.paymentMethods.remove")}
            keepLabel={t("mobile.ui.reason.keep")}
            onConfirm={doRemove}
          />
        </View>
      </Card>
    </View>
  );
}
