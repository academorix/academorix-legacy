/*
 * The collection of one order (C-shop-orders, MobileFamilyShopOrders frames 5, 6 and 9): where it is
 * collected, who hands it over, and the collection code to show there. The code is a `CodeDisplay`
 * (its characters arrive once, read out one by one with its label), never typed text and never in
 * a test id, a log or a notification.
 *
 * The family read of an order has no collection code or point yet, so this is props-driven: the route
 * passes `collection` when the server returns it and the section does not show without it (no
 * invented code, no demo venue). A collected order shows when it was collected instead of the code.
 */
import { Text, View } from "react-native";

import { CodeDisplay } from "@/src/components/ui/code-field";
import { MediaStage } from "@/src/components/ui/media-stage";
import { Pill } from "@/src/components/ui/pill";
import { Card, Section } from "@/src/components/ui/section";
import { shortDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";

import type { CollectionPointView } from "./checkout-collection";

export interface OrderCollectionView {
  /** The code to show when collecting; null once it has been collected or is not ready yet. */
  code: string | null;
  /** Where and who; null = not stated. */
  point: CollectionPointView | null;
  /** The day it was collected; null = not yet. */
  collectedOn: string | null;
}

export function OrderCollection({ collection }: { collection: OrderCollectionView | null }) {
  const { t } = useI18n();
  if (!collection || (!collection.code && !collection.collectedOn && !collection.point)) {
    return null;
  }
  const { code, point, collectedOn } = collection;
  return (
    <Section title={t("mobile.orders.collect.title")}>
      <Card className="gap-4 p-0">
        {point ? (
          <MediaStage
            ratio="16:9"
            label={point.picture?.label ?? t("mobile.checkout.venuePicture", { name: point.venue })}
            uri={point.picture?.uri}
            programme={point.programme}
          />
        ) : null}
        <View testID="order.collection" className="gap-3 p-4">
          {point ? (
            <View className="gap-0.5">
              <Text className="font-body-semibold text-base text-foreground">{point.name}</Text>
              <Text className="font-body text-sm text-muted">
                {[point.venue, point.hours].filter(Boolean).join(" · ")}
              </Text>
              {point.handoverBy ? (
                <Text className="font-body text-xs text-muted">
                  {t("mobile.checkout.handover", { name: point.handoverBy })}
                </Text>
              ) : null}
            </View>
          ) : null}
          {collectedOn ? (
            <View className="flex-row items-center gap-2">
              <Pill label={t("mobile.orders.collect.collected")} tone="success" />
              <Text className="font-body text-sm text-muted">{shortDate(collectedOn)}</Text>
            </View>
          ) : code ? (
            <View className="gap-2">
              <Text className="font-body text-sm text-muted">
                {t("mobile.orders.collect.show")}
              </Text>
              <CodeDisplay
                testID="order.collection.code"
                code={code}
                label={t("mobile.orders.collect.codeLabel")}
              />
            </View>
          ) : null}
        </View>
      </Card>
    </Section>
  );
}
