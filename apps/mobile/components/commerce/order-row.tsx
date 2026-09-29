import type { OrderRow as OrderRowData } from "@academorix/api";
import { formatMoney } from "@academorix/domain";
import { router } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { ChevronRight, ShoppingBag } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { shortDate } from "@/lib/format";

import { ORDER_KIND, ORDER_STATUS } from "./labels";

/** One order in a list: summary, kinds + children, date, total and status. */
export function OrderRow({ order }: { order: OrderRowData }) {
  const s = ORDER_STATUS[order.status];
  const toPay = order.status === "pending_payment";
  const kinds = order.kinds.map((k) => ORDER_KIND[k]).join(", ");
  const who = order.athleteNames.join(", ");
  const total = formatMoney(order.total);
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={`Order ${order.number}, ${order.summary}, ${total}, ${s.label}`}
      onPress={() => router.push({ pathname: "/orders/[id]", params: { id: order.id } })}
      className="flex-row items-center gap-3 px-4 py-3"
    >
      <View
        className={`size-10 items-center justify-center rounded-lg ${toPay ? "bg-warning-soft" : "bg-surface-secondary"}`}
      >
        <Icon as={ShoppingBag} size={18} color={toPay ? "warning-soft-foreground" : "muted"} />
      </View>
      <View className="flex-1 gap-0.5">
        <Text numberOfLines={1} className="font-body-semibold text-base text-foreground">
          {order.summary}
        </Text>
        <Text numberOfLines={1} className="font-body text-xs text-muted">
          {[kinds, who].filter(Boolean).join(" · ")}
        </Text>
        <Text className="font-body text-xs text-muted">
          {order.number} · {shortDate(order.createdAt)}
        </Text>
      </View>
      <View className="items-end gap-1">
        <Text
          className="font-heading-semibold text-base text-foreground"
          style={{ fontVariant: ["tabular-nums"] }}
        >
          {total}
        </Text>
        <Pill label={s.label} tone={s.tone} />
      </View>
      <Icon as={ChevronRight} mirror size={18} color="muted" />
    </PressableFeedback>
  );
}
