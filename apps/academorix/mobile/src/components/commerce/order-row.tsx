import type { OrderRow as OrderRowData } from "@academorix/api";
import { formatMoney } from "@academorix/domain";
import { router } from "expo-router";
import { Text, View } from "react-native";

import type { ShopPicture } from "@/src/components/shop/types";
import { MediaStage } from "@/src/components/ui/media-stage";
import { Pill } from "@/src/components/ui/pill";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { shortDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";

import { ORDER_KIND_KEY, ORDER_STATUS } from "./labels";

/**
 * One order in a list (C-shop-orders, MobileFamilyShopOrders frames 4, 10 and 11): the product
 * picture on a stage, the summary, the kinds and children, number and date, then the total and the
 * status chip. An order for a child takes the stripe on its start edge; a household order (a pack
 * or a membership for no one in particular) takes none. The row is the one 44 pt target.
 *
 * The list read has no product picture per order yet (`OrderRow` carries none), so `picture` is
 * optional: given, the stage shows what the server signed; absent, it keeps its tone ground. The
 * total is the server's integer minor units through `formatMoney`, plain text, never animated.
 */
export function OrderRow({
  order,
  picture,
}: {
  order: OrderRowData;
  /** The first line's product picture, when the server returns it. */
  picture?: ShopPicture | null | undefined;
}) {
  const { t } = useI18n();
  const s = ORDER_STATUS[order.status];
  const kinds = order.kinds.map((k) => t(ORDER_KIND_KEY[k])).join(", ");
  const who = order.athleteNames.join(", ");
  const total = formatMoney(order.total);
  return (
    <StripeRow
      testID={`orders.row.${order.id}`}
      stripe={order.athleteNames.length > 0}
      title={order.summary}
      // The number and date lead: they identify the order and must never be the part that is cut off
      // when the kinds and children line wraps.
      subtitle={`${order.number} · ${shortDate(order.createdAt)}\n${[kinds, who].filter(Boolean).join(" · ")}`}
      subtitleLines={2}
      accessibilityLabel={t("mobile.commerce.orderRow.a11y", {
        number: order.number,
        summary: order.summary,
        total,
        status: t(s.labelKey),
      })}
      leading={
        <View className="w-12">
          <MediaStage
            ratio="1:1"
            rounded
            label={picture?.label ?? t("mobile.shop.pictureOf", { name: order.summary })}
            uri={picture?.uri}
          />
        </View>
      }
      trailing={
        <View className="items-end gap-1">
          <Text
            className="font-heading-semibold text-base text-foreground"
            style={{ fontVariant: ["tabular-nums"] }}
          >
            {total}
          </Text>
          <Pill rowHeight label={t(s.labelKey)} tone={s.tone} />
        </View>
      }
      onPress={() => router.push({ pathname: "/orders/[id]", params: { id: order.id } })}
    />
  );
}
