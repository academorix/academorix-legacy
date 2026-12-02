import { Stack } from "expo-router";

import { ShopModuleGate, ShopUnavailable } from "@/src/components/shop/shop-gate";
import { useI18n } from "@/src/components/i18n/i18n";

/*
 * One product. Gated like the shop home: no family catalogue read yet, so the "not open yet"
 * state shows. `ProductDetail` (components/shop) is the finished screen; give it the product,
 * the family's children and `useBasket().add` when the read exists.
 */
export default function ShopProductRoute() {
  const { t } = useI18n();
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.shop.product") }} />
      <ShopModuleGate>
        <ShopUnavailable />
      </ShopModuleGate>
    </>
  );
}
