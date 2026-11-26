/*
 * KitPackCard (C-shop, MobileFamilyShop frame 4): a kit pack is the set of kit items a team asks
 * for, sold together, as opposed to a session pack (credits for sessions, `app/packs.tsx`). The
 * card belongs to a team, so it takes the programme stripe: the pack's name, how many items and
 * the price on the first line, then every item as a small picture on a stage with its name and the
 * size the pack gives, then one action. With several packs on a screen only one Add is the
 * accent (`accent` false = secondary), like the session packs.
 * Props only: there is no kit-pack read yet, so the caller supplies the pack.
 */
import { Button } from "heroui-native";
import { Text, View } from "react-native";

import { RowDivider } from "@/components/commerce/rows";
import { MediaStage } from "@/components/ui/media-stage";
import { Pill } from "@/components/ui/pill";
import { heroPressAnimation } from "@/components/ui/press";
import { StripeRow } from "@/components/ui/stripe-row";
import { DisplayNum } from "@/components/ui/typography";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useReducedMotion } from "@/lib/motion";
import { usePriceText } from "@/lib/price";

import type { KitPackView } from "./types";

export function KitPackCard({
  pack,
  accent = true,
  onAdd,
}: {
  pack: KitPackView;
  /** This card's Add is the screen's one accent action. */
  accent?: boolean;
  onAdd: () => void;
}) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const priceText = usePriceText();
  const price = priceText(pack.price);
  return (
    <StripeRow
      testID={`shop.kitPack.${pack.id}`}
      title={pack.name}
      subtitle={t("mobile.shop.itemCount", { count: pack.items.length })}
      programme={pack.programme}
      trailing={
        <DisplayNum testID={`shop.kitPack.${pack.id}.price`} className="text-2xl">
          {price}
        </DisplayNum>
      }
    >
      <View className="gap-0">
        {pack.items.map((it, i) => (
          <View key={it.id}>
            {i > 0 ? <RowDivider /> : null}
            <View
              testID={`shop.kitPack.${pack.id}.item.${it.id}`}
              className="min-h-14 flex-row items-center gap-3 py-2"
            >
              <View className="w-12">
                <MediaStage
                  ratio="1:1"
                  rounded
                  label={it.picture?.label ?? t("mobile.shop.pictureOf", { name: it.name })}
                  uri={it.picture?.uri}
                  programme={pack.programme}
                />
              </View>
              <Text
                numberOfLines={2}
                className="min-w-0 flex-1 font-body text-base text-foreground"
              >
                {it.name}
              </Text>
              {it.size ? (
                <Text className="font-body-semibold text-sm text-muted">
                  {t("mobile.shop.sizeValue", { size: it.size })}
                </Text>
              ) : null}
            </View>
          </View>
        ))}
      </View>
      {pack.soldOut ? (
        <View className="flex-row">
          <Pill label={t("mobile.shop.soldOut")} tone="warning" />
        </View>
      ) : (
        <Button
          testID={`shop.kitPack.${pack.id}.add`}
          size="md"
          variant={accent ? "primary" : "secondary"}
          animation={heroPressAnimation(reduced)}
          accessibilityLabel={t("mobile.shop.kitPackAddA11y", { name: pack.name, price })}
          onPress={() => {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            onAdd();
          }}
        >
          <Button.Label className="font-body-semibold">{t("mobile.shop.kitPackAdd")}</Button.Label>
        </Button>
      )}
    </StripeRow>
  );
}
