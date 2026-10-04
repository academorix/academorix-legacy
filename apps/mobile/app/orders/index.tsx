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
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.header.orders") }} />
      <Screen onRefresh={() => q.refetch()}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="gap-2 px-4"
          className="-mx-4 grow-0"
          accessibilityLabel={t("mobile.orders.list.filterA11y")}
        >
          {FILTERS.map((f) => (
            <FilterChip
              key={f}
              label={f === "all" ? t("mobile.orders.list.all") : t(ORDER_STATUS[f].labelKey)}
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
