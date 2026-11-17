import { useOrderQuote } from "@academorix/api/react";
import { Stack, useRouter } from "expo-router";
import { useMemo } from "react";

import { toDraft } from "@/components/shop/basket-store";
import { BasketView, type BasketLineView } from "@/components/shop/basket-view";
import { ShopModuleGate } from "@/components/shop/shop-gate";
import { useBasket } from "@/components/shop/use-basket";
import { useI18n } from "@/lib/i18n";
import { useSignedIn } from "@/lib/session";

/*
 * The basket. Which items and how many is device state (`useBasket`, per signed-in user); every
 * price, discount, VAT and total is the order quote's answer (`useOrderQuote`), never added up
 * here. Check-out belongs to the orders flow (`/shop/checkout`) and stays off until the quote is
 * ready and has no problems. With nothing added the empty basket shows.
 */
export default function BasketRoute() {
  const { t } = useI18n();
  const router = useRouter();
  const { me } = useSignedIn();
  const userId = me.user.id;
  const basket = useBasket(userId);
  const draft = useMemo(() => toDraft(userId, basket.lines), [userId, basket.lines]);
  const quote = useOrderQuote(draft);
  const answer = quote.data;
  // The quote answers its lines in the order of the draft; a stale answer (a line just removed)
  // is not matched by position, so a row shows no price until the new quote arrives.
  const matched = answer && answer.lines.length === basket.lines.length ? answer.lines : null;
  const lines: BasketLineView[] = basket.lines.map((l, i) => ({
    key: l.key,
    name: l.name,
    variant: l.variant,
    athleteName: l.athleteName,
    quantity: l.quantity,
    picture: l.picture,
    unit: matched?.[i]?.unit ?? null,
    total: matched?.[i]?.total ?? null,
  }));
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.shop.basketTitle"), headerLargeTitle: true }} />
      <ShopModuleGate>
        <BasketView
          lines={lines}
          totals={
            answer
              ? {
                  subtotal: answer.subtotal,
                  discount: answer.discount,
                  tax: answer.tax,
                  total: answer.total,
                }
              : null
          }
          pricing={answer ? "ready" : quote.isError ? "error" : "loading"}
          problems={answer?.problems.map((p) => p.message) ?? []}
          refreshing={!!answer && (quote.isPlaceholderData || quote.isFetching)}
          onQuantity={basket.setQuantity}
          onRemove={basket.remove}
          onRetry={() => void quote.refetch()}
          onCheckout={() => router.push("/shop/checkout")}
          onBrowse={() => router.push("/shop")}
          onRefresh={() => (draft ? quote.refetch() : Promise.resolve())}
        />
      </ShopModuleGate>
    </>
  );
}
