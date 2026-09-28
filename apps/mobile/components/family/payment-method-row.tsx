import type { PaymentMethod } from "@academorix/domain";
import { CreditCard, Smartphone } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";

import { paymentMethodExpiry, paymentMethodLabel } from "./money";

/** Brand + last 4 (never more), expiry, and a "Default" pill. */
export function PaymentMethodRow({ method }: { method: PaymentMethod }) {
  const wallet = method.brand === "apple_pay" || method.brand === "google_pay";
  const expiry = paymentMethodExpiry(method);
  return (
    <View className="flex-1 flex-row items-center gap-3">
      <View className="size-10 items-center justify-center rounded-lg bg-surface-secondary">
        <Icon as={wallet ? Smartphone : CreditCard} size={18} color="muted" />
      </View>
      <View className="flex-1">
        <Text className="font-body-semibold text-base text-foreground">
          {paymentMethodLabel(method)}
        </Text>
        {expiry ? <Text className="font-body text-xs text-muted">{expiry}</Text> : null}
      </View>
      {method.isDefault ? <Pill label="Default" tone="accent" /> : null}
    </View>
  );
}
