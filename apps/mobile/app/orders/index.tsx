import { useMyOrders } from "@academorix/api/react";
import type { OrderStatus } from "@academorix/domain";
import { Stack } from "expo-router";
import { ShoppingBag } from "lucide-react-native";
import { Fragment, useState } from "react";
import { ScrollView, View } from "react-native";

import { ORDER_STATUS } from "@/components/commerce/labels";
import { OrderRow } from "@/components/commerce/order-row";
import { FilterChip } from "@/components/coach/filter-chip";
import { Empty } from "@/components/ui/empty";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card } from "@/components/ui/section";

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
  const [status, setStatus] = useState<OrderStatus | "all">("all");
  const q = useMyOrders(status === "all" ? undefined : status);
  return (
    <>
      <Stack.Screen options={{ title: "Orders" }} />
      <Screen onRefresh={() => q.refetch()}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="gap-2 px-4"
          className="-mx-4 grow-0"
          accessibilityLabel="Filter orders by status"
        >
          {FILTERS.map((f) => (
            <FilterChip
              key={f}
              label={f === "all" ? "All" : ORDER_STATUS[f].label}
              selected={status === f}
              onPress={() => setStatus(f)}
            />
          ))}
        </ScrollView>
        <QueryState query={q}>
          {(orders) =>
            orders.length === 0 ? (
              <Empty
                icon={ShoppingBag}
                title={status === "all" ? "No orders yet" : "Nothing here"}
                description={
                  status === "all"
                    ? "Memberships, camps, events and kit you buy show up here."
                    : `No orders are ${ORDER_STATUS[status].label.toLowerCase()} right now.`
                }
              />
            ) : (
              <Card className="p-0">
                {orders.map((o, i) => (
                  <Fragment key={o.id}>
                    {i > 0 ? <View className="mx-4 h-px bg-border" /> : null}
                    <OrderRow order={o} />
                  </Fragment>
                ))}
              </Card>
            )
          }
        </QueryState>
      </Screen>
    </>
  );
}
