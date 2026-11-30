import { Stack } from "expo-router";

import { ShopModuleGate, ShopUnavailable } from "@/src/components/shop/shop-gate";
import { useI18n } from "@/src/components/i18n/i18n";

/*
 * The basket. HIGH RISK money: the server has no family quote (the only quote is the staff one,
 * `POST /commerce/admin/orders/quote`, which takes a payer id and needs `orders.manage`), and a
 * family screen never calls it, so there is no price to show and the route shows the shop's "not
 * open yet" state, the same as the shop home and check-out. The finished `BasketView` stays in
 * `components/shop` (props-driven; prices are always the quote's answer, never added up on the
 * device). When the commerce lane ships the contract in `src/components/shop/family-orders.ts`, wire
 * `useBasket` and the family quote here.
 */
export default function BasketRoute() {
  const { t } = useI18n();
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.shop.basketTitle"), headerLargeTitle: true }} />
      <ShopModuleGate>
        <ShopUnavailable />
      </ShopModuleGate>
    </>
  );
}
