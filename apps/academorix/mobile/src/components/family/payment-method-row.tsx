import { isCardExpired, type PaymentMethod } from "@academorix/domain";

import { cardToday } from "@/src/components/commerce/card-expiry-model";
import { CreditCard, Smartphone } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";

import { useI18n } from "@/src/components/i18n/i18n";

import { paymentMethodLabel } from "./money";

/**
 * The little card a saved method sits on: a card-shaped tile (wallets get a phone), muted when the
 * card has expired. Decorative: the method's name is always written beside it. It never shows
 * more than the brand, so the provider's secure field stays the only place a number is typed.
 */
export function MethodTile({ wallet, expired = false }: { wallet: boolean; expired?: boolean }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className={`h-9 w-14 items-center justify-center overflow-hidden rounded-md border ${
        expired ? "border-danger bg-danger-soft" : "border-border bg-surface-secondary"
      }`}
    >
      <View className="absolute inset-x-0 top-2 h-1.5 bg-border" />
      <Icon
        as={wallet ? Smartphone : CreditCard}
        size={18}
        color={expired ? "danger-soft-foreground" : "muted"}
      />
    </View>
  );
}

/** Brand + last 4 (never more), expiry, and a "Default" pill. */
export function PaymentMethodRow({ method }: { method: PaymentMethod }) {
  const { t } = useI18n();
  const wallet = method.brand === "apple_pay" || method.brand === "google_pay";
  // The day the row was first drawn (not read from the clock during every render).
  const [today] = useState(() => cardToday(new Date()));
  const expired = isCardExpired(method, today);
  const expiry =
    method.expMonth && method.expYear
      ? t(expired ? "mobile.family.paymentMethod.expired" : "mobile.family.paymentMethod.expires", {
          month: String(method.expMonth).padStart(2, "0"),
          year: String(method.expYear).slice(-2),
        })
      : null;
  return (
    <View className="flex-1 flex-row items-center gap-3">
      <MethodTile wallet={wallet} expired={expired} />
      <View className="min-w-0 flex-1">
        <Text className="font-body-semibold text-base text-foreground">
          {paymentMethodLabel(method)}
        </Text>
        {expiry ? (
          <Text className={`font-body text-xs ${expired ? "text-danger" : "text-muted"}`}>
            {expiry}
          </Text>
        ) : null}
      </View>
      {expired ? <Pill label={t("mobile.labels.state.expired")} tone="danger" /> : null}
      {method.isDefault ? (
        <Pill label={t("mobile.family.paymentMethod.default")} tone="accent" />
      ) : null}
    </View>
  );
}
