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
import { Button, Switch, useToast } from "heroui-native";
import { CreditCard, Lock, Plus, Smartphone } from "lucide-react-native";
import { Fragment } from "react";
import { Alert, Pressable, Text, View } from "react-native";

import { toastFailure, toastSuccess } from "@/components/commerce/feedback";
import { paymentMethodExpiry } from "@/components/family/money";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";

/**
 * Saved cards — brand, last 4 and expiry only (the provider holds the card). One default,
 * one autopay card; set default, toggle autopay, remove, add. The server re-checks every rule
 * (expired cards can't be default/autopay, a card funding a plan can't be removed).
 */
export default function PaymentMethods() {
  const q = useSavedPaymentMethods();
  return (
    <>
      <Stack.Screen
        options={{
          title: "Payment methods",
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add a card"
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
                title="No saved cards"
                description="Save a card to pay invoices in a tap, or switch on autopay."
                actionLabel="Add a card"
                onAction={() => router.push("/payment-methods/new")}
              />
            ) : (
              <Section title="Saved">
                <Card className="p-0">
                  {methods.map((m, i) => (
                    <Fragment key={m.id}>
                      {i > 0 ? <View className="mx-4 h-px bg-border" /> : null}
                      <MethodItem method={m} />
                    </Fragment>
                  ))}
                </Card>
                <Text className="px-1 font-body text-xs text-muted">
                  Autopay charges one card automatically when an invoice is issued. You can save up
                  to 5 cards.
                </Text>
              </Section>
            )}
            {methods.length > 0 ? (
              <Button
                variant="secondary"
                onPress={() => router.push("/payment-methods/new")}
                accessibilityLabel="Add a card"
              >
                <Icon as={Plus} size={18} />
                <Button.Label className="font-body-semibold">Add a card</Button.Label>
              </Button>
            ) : null}
            <View className="flex-row items-center gap-2 px-1">
              <Icon as={Lock} size={14} color="muted" />
              <Text className="flex-1 font-body text-xs text-muted">
                We never see or store your full card number or security code.
              </Text>
            </View>
          </Screen>
        )}
      </QueryState>
    </>
  );
}

function MethodItem({ method: m }: { method: SavedPaymentMethod }) {
  const { toast } = useToast();
  const setDefault = useSetDefaultPaymentMethod();
  const setAutopay = useSetAutopay();
  const remove = useRemovePaymentMethod();
  const today = toIsoDate(new Date());
  const expired = isCardExpired(m, today);
  const soon = isCardExpiringSoon(m, today);
  const wallet = m.brand === "apple_pay" || m.brand === "google_pay";
  const label = describeMethod(m);
  const expiry = paymentMethodExpiry(m);
  const busy = setDefault.isPending || setAutopay.isPending || remove.isPending;

  const makeDefault = async () => {
    try {
      await setDefault.mutateAsync({ paymentMethodId: m.id });
      toastSuccess(toast, "Default card updated", label);
    } catch (e) {
      toastFailure(toast, "Couldn't change the default", e);
    }
  };
  const toggleAutopay = async (enabled: boolean) => {
    try {
      await setAutopay.mutateAsync({ paymentMethodId: m.id, enabled });
      toastSuccess(toast, enabled ? "Autopay on" : "Autopay off", label);
    } catch (e) {
      toastFailure(toast, "Couldn't change autopay", e);
    }
  };
  const confirmRemove = () =>
    Alert.alert(
      `Remove ${label}?`,
      m.autopay
        ? "Autopay uses this card — invoices won't be paid automatically until you pick another."
        : "You can add it again at any time.",
      [
        { text: "Keep", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () =>
            void remove
              .mutateAsync({ paymentMethodId: m.id })
              .then(() => toastSuccess(toast, "Card removed", label))
              .catch((e: unknown) => toastFailure(toast, "Couldn't remove the card", e)),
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
              {expired ? expiry.replace("Expires", "Expired") : expiry}
            </Text>
          ) : null}
        </View>
        <View className="items-end gap-1">
          {m.isDefault ? <Pill label="Default" tone="accent" /> : null}
          {expired ? (
            <Pill label="Expired" tone="danger" />
          ) : soon ? (
            <Pill label="Expiring soon" tone="warning" />
          ) : null}
        </View>
      </View>

      <View className="flex-row items-center justify-between gap-3">
        <View className="flex-1">
          <Text className="font-body-medium text-sm text-foreground">Autopay</Text>
          <Text className="font-body text-xs text-muted">
            {expired
              ? "Not available on an expired card"
              : m.autopay
                ? "Pays new invoices automatically"
                : "Off"}
          </Text>
        </View>
        <Switch
          isSelected={m.autopay}
          isDisabled={busy || (expired && !m.autopay)}
          onSelectedChange={(v) => void toggleAutopay(v)}
          accessibilityLabel={`Autopay with ${label}`}
        />
      </View>

      <View className="flex-row gap-2">
        {!m.isDefault ? (
          <Button
            size="sm"
            variant="secondary"
            isDisabled={busy || expired}
            onPress={() => void makeDefault()}
            accessibilityLabel={`Make ${label} the default`}
          >
            <Button.Label className="font-body-semibold">Make default</Button.Label>
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="ghost"
          isDisabled={busy}
          onPress={confirmRemove}
          accessibilityLabel={`Remove ${label}`}
        >
          <Button.Label className="font-body-semibold text-danger">Remove</Button.Label>
        </Button>
      </View>
    </View>
  );
}
