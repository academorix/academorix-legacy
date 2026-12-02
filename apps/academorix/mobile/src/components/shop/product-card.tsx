/*
 * ProductCard and the two-column grid of them (C-shop, MobileFamilyShop frames 1 and 2). A card is
 * the kit's PhotoCard: the picture on a MediaStage (ratio 4:5, the programme's tone while the
 * picture is not there), the name, the price (integer money through `usePriceText`, never
 * animated) and, when it is sold out, a glass tag on the picture. Sold out is a word, not only a
 * dimmed card. The whole card is the one target.
 */
import type { ReactNode } from "react";
import { View } from "react-native";

import { GlassTag } from "@/src/components/ui/media-stage";
import { PhotoCard } from "@/src/components/ui/photo-card";
import { useI18n } from "@/src/components/i18n/i18n";
import { usePriceText } from "@/src/functions/price.function";

import type { ShopProductView } from "./types";

export function ProductCard({
  product,
  onPress,
  className = "",
}: {
  product: ShopProductView;
  onPress: () => void;
  className?: string;
}) {
  const { t } = useI18n();
  const priceText = usePriceText();
  const price = priceText(product.price);
  return (
    <PhotoCard
      testID={`shop.product.${product.id}`}
      title={product.name}
      subtitle={price}
      pictureLabel={product.picture?.label ?? t("mobile.shop.pictureOf", { name: product.name })}
      uri={product.picture?.uri}
      programme={product.programme}
      ratio="4:5"
      bottomStart={
        product.soldOut ? (
          <GlassTag
            testID={`shop.product.${product.id}.soldOut`}
            label={t("mobile.shop.soldOut")}
          />
        ) : undefined
      }
      accessibilityLabel={
        product.soldOut
          ? t("mobile.shop.productSoldOutA11y", { name: product.name, price })
          : t("mobile.shop.productA11y", { name: product.name, price })
      }
      onPress={onPress}
      className={`${product.soldOut ? "opacity-80" : ""} ${className}`}
    />
  );
}

/** Rows of two (a collection can grow, so a list virtualises rows, not cards). */
export function pairUp<T>(items: readonly T[]): (readonly [T, T | null])[] {
  const rows: (readonly [T, T | null])[] = [];
  for (let i = 0; i < items.length; i += 2) rows.push([items[i] as T, items[i + 1] ?? null]);
  return rows;
}

/** One row of the grid: two cards of the same width; an odd last card leaves its half empty. */
export function ProductRow({
  pair,
  onOpenProduct,
}: {
  pair: readonly [ShopProductView, ShopProductView | null];
  onOpenProduct: (id: string) => void;
}): ReactNode {
  const [a, b] = pair;
  return (
    <View className="flex-row gap-3">
      <ProductCard product={a} onPress={() => onOpenProduct(a.id)} className="flex-1" />
      {b ? (
        <ProductCard product={b} onPress={() => onOpenProduct(b.id)} className="flex-1" />
      ) : (
        <View className="flex-1" />
      )}
    </View>
  );
}
