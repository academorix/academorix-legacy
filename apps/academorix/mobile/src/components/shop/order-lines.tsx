/*
 * The lines of one order (C-shop-orders, MobileFamilyShopOrders frames 5 and 6): a product picture
 * on a stage, what it is, for which child and in which size, the quantity, discount and VAT, and
 * the kit return window. The family read of an order has no product picture per line yet
 * (`OrderLineView` carries none), so `pictures` is an optional map by line id: given, the stage
 * shows the picture the server signed; absent, the stage keeps its tone ground. Amounts are what the
 * server answered (integer minor units through `formatMoney`), plain text, never animated.
 */
import type { OrderLineView } from "@academorix/api";
import { formatMoney } from "@academorix/domain";
import { Fragment } from "react";
import { Text, View } from "react-native";

import { ORDER_KIND_KEY } from "@/src/components/commerce/labels";
import { KeyValue } from "@/src/components/commerce/rows";
import { MediaStage } from "@/src/components/ui/media-stage";
import { shortDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";

import type { ShopPicture } from "./types";

export function OrderLineRows({
  lines,
  pictures,
}: {
  lines: readonly OrderLineView[];
  /** Product pictures by order line id, when the server returns them. */
  pictures?: Readonly<Record<string, ShopPicture>> | undefined;
}) {
  const { t } = useI18n();
  return (
    <>
      {lines.map((l, i) => {
        const picture = pictures?.[l.id];
        return (
          <Fragment key={l.id}>
            {i > 0 ? <View className="h-px bg-border" /> : null}
            <View testID={`order.line.${l.id}`} className="gap-1">
              <View className="flex-row gap-3">
                <View className="w-14">
                  <MediaStage
                    ratio="1:1"
                    rounded
                    label={picture?.label ?? t("mobile.shop.pictureOf", { name: l.description })}
                    uri={picture?.uri}
                  />
                </View>
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text className="font-body-semibold text-sm text-foreground">
                    {l.description}
                  </Text>
                  <Text className="font-body text-xs text-muted">
                    {[t(ORDER_KIND_KEY[l.kind]), l.athleteName, l.variant]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                  {l.quantity !== 1 ? (
                    <Text className="font-body text-xs text-muted">
                      {l.quantity} × {formatMoney(l.unit)}
                    </Text>
                  ) : null}
                </View>
                <Text
                  className="font-body-medium text-sm text-foreground"
                  style={{ fontVariant: ["tabular-nums"] }}
                >
                  {formatMoney(l.total)}
                </Text>
              </View>
              {l.discount.amountMinor > 0 ? (
                <KeyValue
                  label={t("mobile.orders.detail.discount")}
                  value={`−${formatMoney(l.discount)}`}
                  tone="success"
                />
              ) : null}
              {l.tax.amountMinor > 0 ? (
                <KeyValue
                  label={t("mobile.orders.detail.vat")}
                  value={formatMoney(l.tax)}
                  tone="muted"
                />
              ) : null}
              {l.kind === "kit" && l.returnWindowEndsOn ? (
                <Text className="font-body text-xs text-muted">
                  {l.returnBlocker ??
                    t("mobile.orders.detail.returnableUntil", {
                      date: shortDate(l.returnWindowEndsOn),
                    })}
                </Text>
              ) : null}
            </View>
          </Fragment>
        );
      })}
    </>
  );
}
