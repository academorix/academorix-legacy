import { useMyOrders } from "@academorix/api/react";
import type { OrderStatus } from "@academorix/domain";
import { Stack } from "expo-router";
import { ShoppingBag } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { FilterSegment, filterToolbar } from "@/src/components/bottom-toolbar/bottom-toolbar";
import { ORDER_STATUS } from "@/src/components/commerce/labels";
import { OrderRow } from "@/src/components/commerce/order-row";
import { Empty } from "@/src/components/ui/empty";
import { Rise } from "@/src/components/ui/rise";
import { ListScreen, QueryState } from "@/src/components/ui/screen";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { useI18n } from "@/src/components/i18n/i18n";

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

/**
 * Everything the household bought — memberships, packs, camps, events, kit — newest first. A tone
 * pool opens the list; each order is a row with its product picture, a stripe when it is for a
 * child, the total and its status chip (the total is the server's integer minor units, plain text).
 */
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
        testID="orders.list"
        data={q.data}
        keyExtractor={(o) => o.id}
        renderItem={(o) => <OrderRow order={o} />}
        onRefresh={() => q.refetch()}
        pending={
          <QueryState query={q} title={t("mobile.queryState.title.orders")}>
            {() => null}
          </QueryState>
        }
        header={
          <View>
            <ToneGlow testID="orders.glow" height={220} />
            <Rise index={0}>
              <FilterSegment options={options} value={status} onChange={setStatus} />
            </Rise>
          </View>
        }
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
