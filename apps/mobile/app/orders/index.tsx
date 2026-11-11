import { useMyOrders } from "@academorix/api/react";
import type { OrderStatus } from "@academorix/domain";
import { Stack } from "expo-router";
import { ShoppingBag } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { FilterSegment, filterToolbar } from "@/components/bottom-toolbar";
import { ORDER_STATUS } from "@/components/commerce/labels";
import { OrderRow } from "@/components/commerce/order-row";
import { Empty } from "@/components/ui/empty";
import { ListScreen, QueryState } from "@/components/ui/screen";
import { useI18n } from "@/lib/i18n";

const FILTERS: readonly (OrderStatus | "all")[] = [
  "all",
  "pending_payment",
  "paid",
  "fulfilled",
  "completed",
  "partially_refunded",
  "refunded",
  "cancelled",
];

/** Everything the household bought — memberships, packs, camps, events, kit — newest first. */
export default function Orders() {
  const { t } = useI18n();
  const [status, setStatus] = useState<OrderStatus | "all">("all");
  const q = useMyOrders(status === "all" ? undefined : status);
  // iOS: status filter in the bottom toolbar (row 4.23); Android keeps the chips.
  const options = FILTERS.map((f) => ({
    value: f,
    label: f === "all" ? t("mobile.orders.list.all") : t(ORDER_STATUS[f].labelKey),
  }));
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.header.orders") }} />
      {filterToolbar({
        title: t("mobile.orders.list.filterA11y"),
        options,
        value: status,
        onChange: setStatus,
      })}
      <ListScreen
        data={q.data}
        grouped
        keyExtractor={(o) => o.id}
        renderItem={(o, i) => (
          <>
            {i > 0 ? <View className="mx-4 h-px bg-border" /> : null}
            <OrderRow order={o} />
          </>
        )}
        onRefresh={() => q.refetch()}
        pending={<QueryState query={q}>{() => null}</QueryState>}
        header={<FilterSegment options={options} value={status} onChange={setStatus} />}
        empty={
          <Empty
            icon={ShoppingBag}
            title={
              status === "all"
                ? t("mobile.orders.list.emptyTitle")
                : t("mobile.orders.list.emptyNone")
            }
            description={
              status === "all"
                ? t("mobile.orders.list.emptyDesc")
                : t("mobile.orders.list.emptyStatus", {
                    status: t(ORDER_STATUS[status].labelKey).toLowerCase(),
                  })
            }
          />
        }
      />
    </>
  );
}
