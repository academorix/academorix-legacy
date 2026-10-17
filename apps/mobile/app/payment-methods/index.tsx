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
  toIsoDate,
  type SavedPaymentMethod,
} from "@academorix/domain";
import { router, Stack } from "expo-router";
import { Button, Switch } from "heroui-native";
import { CreditCard, Lock, Plus, Smartphone } from "lucide-react-native";
import { Fragment } from "react";
import { Alert, Pressable, Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { toastFailure, toastSuccess } from "@/components/commerce/feedback";
import { paymentMethodExpiry } from "@/components/family/money";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { useI18n } from "@/lib/i18n";

/**
 * Saved cards — brand, last 4 and expiry only (the provider holds the card). One default,
 * one autopay card; set default, toggle autopay, remove, add. The server re-checks every rule
 * (expired cards can't be default/autopay, a card funding a plan can't be removed).
 */
export default function PaymentMethods() {
  const { t } = useI18n();
  const q = useSavedPaymentMethods();
  return (
    <>
      <Stack.Screen
        options={{
          title: t("mobile.header.paymentMethods"),
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("mobile.header.addCard")}
              hitSlop={10}
              onPress={() => router.push("/payment-methods/new")}
            >
              <Icon as={Plus} size={24} />
            </Pressable>
          ),
        }}
      />
      <QueryState query={q}>
        {(methods) => (
          <Screen onRefresh={() => q.refetch()}>
            {methods.length === 0 ? (
              <Empty
                icon={CreditCard}
                title={t("mobile.paymentMethods.emptyTitle")}
                description={t("mobile.paymentMethods.emptyDesc")}
                actionLabel={t("mobile.header.addCard")}
                onAction={() => router.push("/payment-methods/new")}
              />
            ) : (
              <Section title={t("mobile.paymentMethods.saved")}>
                <Card className="p-0">
                  {methods.map((m, i) => (
                    <Fragment key={m.id}>
                      {i > 0 ? <View className="mx-4 h-px bg-border" /> : null}
                      <MethodItem method={m} />
                    </Fragment>
                  ))}
                </Card>
                <Text className="px-1 font-body text-xs text-muted">
                  {t("mobile.paymentMethods.autopayNote")}
                </Text>
              </Section>
            )}
            {methods.length > 0 ? (
              <Button
                variant="secondary"
                onPress={() => router.push("/payment-methods/new")}
                accessibilityLabel={t("mobile.header.addCard")}
              >
                <Icon as={Plus} size={18} />
                <Button.Label className="font-body-semibold">
                  {t("mobile.header.addCard")}
                </Button.Label>
              </Button>
            ) : null}
            <View className="flex-row items-center gap-2 px-1">
              <Icon as={Lock} size={14} color="muted" />
              <Text className="flex-1 font-body text-xs text-muted">
                {t("mobile.paymentMethods.privacy")}
              </Text>
            </View>
          </Screen>
        )}
      </QueryState>
    </>
  );
}

function MethodItem({ method: m }: { method: SavedPaymentMethod }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const setDefault = useSetDefaultPaymentMethod();
  const setAutopay = useSetAutopay();
  const remove = useRemovePaymentMethod();
  const today = toIsoDate(new Date());
  const expired = isCardExpired(m, today);
  const soon = isCardExpiringSoon(m, today);
  const wallet = m.brand === "apple_pay" || m.brand === "google_pay";
  const label = describeMethod(m);
  const expiry = paymentMethodExpiry(m, expired);
  const busy = setDefault.isPending || setAutopay.isPending || remove.isPending;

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
  const confirmRemove = () =>
    Alert.alert(
      t("mobile.paymentMethods.removeTitle", { label }),
      m.autopay
        ? t("mobile.paymentMethods.removeAutopayBody")
        : t("mobile.paymentMethods.removeBody"),
      [
        { text: t("mobile.ui.reason.keep"), style: "cancel" },
        {
          text: t("mobile.paymentMethods.remove"),
          style: "destructive",
          onPress: () =>
            void remove
              .mutateAsync({ paymentMethodId: m.id })
              .then(() => toastSuccess(toast, t("mobile.paymentMethods.cardRemoved"), label))
              .catch((e: unknown) =>
                toastFailure(toast, t("mobile.paymentMethods.removeFailed"), e),
              ),
        },
      ],
    );

  return (
    <View className="gap-3 px-4 py-3">
      <View className="flex-row items-center gap-3">
        <View className="size-10 items-center justify-center rounded-lg bg-surface-secondary">
          <Icon as={wallet ? Smartphone : CreditCard} size={18} color="muted" />
        </View>
        <View className="flex-1 gap-0.5">
          <Text className="font-body-semibold text-base text-foreground">{label}</Text>
          {expiry ? (
            <Text className={`font-body text-xs ${expired ? "text-danger" : "text-muted"}`}>
              {expiry}
            </Text>
          ) : null}
        </View>
        <View className="items-end gap-1">
          {m.isDefault ? <Pill label={t("mobile.paymentMethods.default")} tone="accent" /> : null}
          {expired ? (
            <Pill label={t("mobile.labels.state.expired")} tone="danger" />
          ) : soon ? (
            <Pill label={t("mobile.paymentMethods.expiringSoon")} tone="warning" />
          ) : null}
        </View>
      </View>

      <View className="flex-row items-center justify-between gap-3">
        <View className="flex-1">
          <Text className="font-body-medium text-sm text-foreground">
            {t("mobile.paymentMethods.autopay")}
          </Text>
          <Text className="font-body text-xs text-muted">
            {expired
              ? t("mobile.paymentMethods.autopayExpired")
              : m.autopay
                ? t("mobile.paymentMethods.autopayOnNote")
                : t("mobile.paymentMethods.off")}
          </Text>
        </View>
        <Switch
          isSelected={m.autopay}
          isDisabled={busy || (expired && !m.autopay)}
          onSelectedChange={(v) => void toggleAutopay(v)}
          accessibilityLabel={t("mobile.paymentMethods.autopayA11y", { label })}
        />
      </View>

      <View className="flex-row gap-2">
        {!m.isDefault ? (
          <Button
            size="sm"
            variant="secondary"
            isDisabled={busy || expired}
            onPress={() => void makeDefault()}
            accessibilityLabel={t("mobile.paymentMethods.makeDefaultA11y", { label })}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.paymentMethods.makeDefault")}
            </Button.Label>
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="ghost"
          isDisabled={busy}
          onPress={confirmRemove}
          accessibilityLabel={t("mobile.paymentMethods.removeA11y", { label })}
        >
          <Button.Label className="font-body-semibold text-danger">
            {t("mobile.paymentMethods.remove")}
          </Button.Label>
        </Button>
      </View>
    </View>
  );
}
