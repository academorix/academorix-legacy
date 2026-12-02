import { Stack } from "expo-router";

import { ShopModuleGate, ShopUnavailable } from "@/src/components/shop/shop-gate";
import { useI18n } from "@/src/components/i18n/i18n";

/*
 * Check-out (C-shop-orders; MobileFamilyShopOrders frames 1 to 3). HIGH RISK money: this screen
 * places nothing today. The server has no family quote and no family place-order endpoint, only the
 * staff ones (`POST /commerce/admin/orders` and its quote, `orders.manage`, a payer id in the body),
 * and a family screen never calls those and never sends a payer id (AGENTS.md rule 10: the payer
 * comes from the session). So the route shows the shop's "not open yet" state, the same as the shop
 * home, and "Place order" does not exist on a family device.
 *
 * The finished screens stay in `components/shop` (props-driven: `CheckoutView`, `CheckoutPlaced`)
 * with the idempotency rules (`checkout-attempt.ts`). When the commerce lane ships the contract
 * written in `src/components/shop/family-orders.ts` (family quote and place, payer from the session),
 * wire the quote and the write here, reusing `attemptFor` / `afterOutcome`, and flip
 * `FAMILY_ORDER_ENDPOINTS_AVAILABLE`.
 */
export default function CheckoutRoute() {
  const { t } = useI18n();
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.shop.checkout"), headerLargeTitle: true }} />
      <ShopModuleGate>
        <ShopUnavailable />
      </ShopModuleGate>
    </>
  );
}
