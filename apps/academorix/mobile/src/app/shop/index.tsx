import { Stack } from "expo-router";

import { ShopModuleGate, ShopUnavailable } from "@/src/components/shop/shop-gate";
import { useI18n } from "@/src/components/i18n/i18n";

/*
 * Shop home. The shop is live at launch, but the family catalogue read (products, collections,
 * pictures, sizes, sold-out) is not on the server yet, so the route shows the shop's "not open
 * yet" state: no demo products. The finished front (`ShopHome`) is in `components/shop` and takes
 * the catalogue as props; wire it here the moment the read exists.
 */
export default function ShopHomeRoute() {
  const { t } = useI18n();
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.shop.title"), headerLargeTitle: true }} />
      <ShopModuleGate>
        <ShopUnavailable />
      </ShopModuleGate>
    </>
  );
}
