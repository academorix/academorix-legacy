import { Stack } from "expo-router";

import { ShopModuleGate, ShopUnavailable } from "@/src/components/shop/shop-gate";
import { useI18n } from "@/src/components/i18n/i18n";

/*
 * One collection. Gated like the shop home: no family catalogue read yet, so the "not open yet"
 * state shows. `CollectionView` (components/shop) is the finished screen; give it the collection
 * and its products when the read exists.
 */
export default function ShopCollectionRoute() {
  const { t } = useI18n();
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.shop.collection") }} />
      <ShopModuleGate>
        <ShopUnavailable />
      </ShopModuleGate>
    </>
  );
}
