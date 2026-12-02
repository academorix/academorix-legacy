/*
 * ShopHome (C-shop, MobileFamilyShop frames 1 and 9 to 12): the shop's front. The Shop lockup, a
 * hero poster that opens the screen, a link to the basket, the collections in a strip (picture
 * first) and the newest products in a grid. Props only: the caller owns the data (there is no
 * family catalogue read yet), so every state below is built here and shown from props.
 * Blocks rise in order; nothing here is money that moves.
 */
import { ChevronRight, ShoppingBag } from "lucide-react-native";
import { ScrollView, Text, View } from "react-native";

import { Empty } from "@/src/components/ui/empty";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Icon } from "@/src/components/ui/icon";
import { PhotoCard } from "@/src/components/ui/photo-card";
import { PressableScale } from "@/src/components/ui/press";
import { ProductLockup } from "@/src/components/ui/product-lockup";
import { Rise } from "@/src/components/ui/rise";
import { Screen } from "@/src/components/ui/screen";
import { Section } from "@/src/components/ui/section";
import { useI18n } from "@/src/components/i18n/i18n";

import { pairUp, ProductRow } from "./product-card";
import type { ShopCollectionView, ShopProductView } from "./types";

export interface ShopHomeProps {
  collections: readonly ShopCollectionView[];
  /** The newest products; the caller limits the list (the full set lives in a collection). */
  products: readonly ShopProductView[];
  /** Items (not lines) in the basket. */
  basketCount: number;
  onOpenCollection: (id: string) => void;
  onOpenProduct: (id: string) => void;
  onOpenBasket: () => void;
  onRefresh?: () => Promise<unknown>;
}

export function ShopHome({
  collections,
  products,
  basketCount,
  onOpenCollection,
  onOpenProduct,
  onOpenBasket,
  onRefresh,
}: ShopHomeProps) {
  const { t } = useI18n();
  const empty = collections.length === 0 && products.length === 0;
  return (
    <Screen testID="shop.home" {...(onRefresh ? { onRefresh } : {})}>
      <Rise index={0}>
        <ProductLockup product="shop" align="start" testID="shop.lockup" />
      </Rise>
      <HeroPoster
        testID="shop.poster"
        index={1}
        eyebrow={t("mobile.shop.eyebrow")}
        title={t("mobile.shop.heroTitle")}
      />
      <Rise index={2}>
        <BasketLink count={basketCount} onPress={onOpenBasket} />
      </Rise>
      {empty ? (
        <Rise index={3}>
          <Empty
            compact
            illustration="empty-inbox"
            title={t("mobile.shop.empty.title")}
            description={t("mobile.shop.empty.body")}
            testID="shop.empty"
          />
        </Rise>
      ) : (
        <>
          {collections.length > 0 ? (
            <Rise index={3}>
              <Section title={t("mobile.shop.collections")}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  className="-mx-4"
                  contentContainerClassName="gap-3 px-4"
                  testID="shop.collections"
                >
                  {collections.map((c) => (
                    <PhotoCard
                      key={c.id}
                      testID={`shop.collection.${c.id}`}
                      title={c.name}
                      subtitle={t("mobile.shop.itemCount", { count: c.itemCount })}
                      pictureLabel={
                        c.picture?.label ?? t("mobile.shop.pictureOf", { name: c.name })
                      }
                      uri={c.picture?.uri}
                      programme={c.programme}
                      ratio="4:5"
                      onPress={() => onOpenCollection(c.id)}
                      className="w-44"
                    />
                  ))}
                </ScrollView>
              </Section>
            </Rise>
          ) : null}
          {products.length > 0 ? (
            <Rise index={4}>
              <Section title={t("mobile.shop.newIn")}>
                <View className="gap-3" testID="shop.products">
                  {pairUp(products).map((pair) => (
                    <ProductRow key={pair[0].id} pair={pair} onOpenProduct={onOpenProduct} />
                  ))}
                </View>
              </Section>
            </Rise>
          ) : null}
        </>
      )}
    </Screen>
  );
}

/** The row that opens the basket, with how many items are in it (a number and a word). */
function BasketLink({ count, onPress }: { count: number; onPress: () => void }) {
  const { t } = useI18n();
  return (
    <PressableScale
      testID="shop.basketLink"
      accessibilityRole="button"
      accessibilityLabel={t("mobile.shop.basketLinkA11y", { count })}
      onPress={onPress}
      className="min-h-11 flex-row items-center gap-3 rounded-lg border border-border bg-surface px-4 py-2.5"
    >
      <Icon as={ShoppingBag} size={20} color="muted" />
      <Text className="flex-1 font-body-semibold text-base text-foreground">
        {t("mobile.shop.basket")}
      </Text>
      <Text className="font-body text-sm text-muted">
        {t("mobile.shop.itemsInBasket", { count })}
      </Text>
      <Icon as={ChevronRight} mirror size={18} color="muted" />
    </PressableScale>
  );
}
