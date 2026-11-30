/*
 * CollectionView (C-shop, MobileFamilyShop frame 2): one collection, a kit or a team's set. A
 * hero poster in the collection's programme tone opens it, then the products as a grid of cards
 * (rows of two, virtualised: a collection can grow). Props only; sold-out cards stay in the grid
 * with their tag so a family sees what exists.
 */
import { Empty } from "@/src/components/ui/empty";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { ListScreen } from "@/src/components/ui/screen";
import { useI18n } from "@/src/components/i18n/i18n";
import type { Programme } from "@/src/functions/programme.function";

import { pairUp, ProductRow } from "./product-card";
import type { ShopProductView } from "./types";

export interface CollectionViewProps {
  name: string;
  programme?: Programme | undefined;
  products: readonly ShopProductView[];
  onOpenProduct: (id: string) => void;
  onRefresh?: () => Promise<unknown>;
}

export function CollectionView({
  name,
  programme,
  products,
  onOpenProduct,
  onRefresh,
}: CollectionViewProps) {
  const { t } = useI18n();
  return (
    <ListScreen
      testID="shop.collection.list"
      data={pairUp(products)}
      keyExtractor={(pair) => pair[0].id}
      {...(onRefresh ? { onRefresh } : {})}
      header={
        <HeroPoster
          testID="shop.collection.poster"
          index={0}
          programme={programme}
          eyebrow={t("mobile.shop.collection")}
          title={name}
        />
      }
      empty={
        <Empty
          compact
          illustration="empty-inbox"
          title={t("mobile.shop.collectionEmpty.title")}
          description={t("mobile.shop.collectionEmpty.body")}
          testID="shop.collection.empty"
        />
      }
      renderItem={(pair) => <ProductRow pair={pair} onOpenProduct={onOpenProduct} />}
    />
  );
}
