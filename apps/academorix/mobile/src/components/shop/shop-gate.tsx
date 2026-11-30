/*
 * The shop's gate. Two reasons a shop route does not show its catalogue:
 *  - the shop's module (`payments`, the module the orders routes also use) is off here: the one
 *    "Coming soon" screen opens instead, named for the module;
 *  - the family catalogue read does not exist yet (the server has `adminProducts` and the pack
 *    catalogue only): `ShopUnavailable` says so in the shop's own words. No demo products, ever.
 * When the catalogue read lands, the routes stop rendering `ShopUnavailable` and map the answer
 * onto the props-driven pieces in this folder.
 */
import { Redirect, useRouter } from "expo-router";
import type { ReactNode } from "react";

import { ProductLockup } from "@/src/components/ui/product-lockup";
import { useI18n } from "@/src/components/i18n/i18n";
import { useModuleOn } from "@/src/functions/modules.function";
import { MessageScreen } from "@/src/components/ui/message-screen";

/** Opens the "Coming soon" screen when the shop's module is off; otherwise renders its children. */
export function ShopModuleGate({ children }: { children: ReactNode }): ReactNode {
  const on = useModuleOn("payments");
  if (!on) return <Redirect href={{ pathname: "/coming-soon", params: { module: "payments" } }} />;
  return children;
}

/** The shop's quiet "not open yet" state: the Shop lockup and one way back. */
export function ShopUnavailable() {
  const { t } = useI18n();
  const router = useRouter();
  return (
    <MessageScreen
      shell="plain"
      rootTestID="shop.unavailable"
      className="px-4 pt-4"
      header={<ProductLockup product="shop" align="start" testID="shop.unavailable.lockup" />}
      illustration="payment"
      title={t("mobile.shop.unavailable.title")}
      description={t("mobile.shop.unavailable.body")}
      action={{
        label: t("mobile.comingSoon.back"),
        testID: "shop.unavailable.back",
        onPress: () => (router.canGoBack() ? router.back() : router.replace("/")),
      }}
    />
  );
}
