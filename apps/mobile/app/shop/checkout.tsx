import { newIdempotencyKey, type OrderView } from "@academorix/api";
import { useCreateOrder, useOrder, useOrderQuote } from "@academorix/api/react";
import { Stack, useRouter } from "expo-router";
import { useMemo, useRef, useState } from "react";

import { toastFailure } from "@/components/commerce/feedback";
import { ORDER_STATUS } from "@/components/commerce/labels";
import { toDraft } from "@/components/shop/basket-store";
import type { BasketLineView } from "@/components/shop/basket-view";
import {
  afterOutcome,
  attemptFor,
  checkoutAttemptStore,
  outcomeOfError,
  checkoutBody,
} from "@/components/shop/checkout-attempt";
import { CheckoutPlaced } from "@/components/shop/checkout-placed";
import { CheckoutView } from "@/components/shop/checkout-view";
import { OrderPayAction } from "@/components/shop/order-pay-action";
import { ShopModuleGate } from "@/components/shop/shop-gate";
import { useBasket } from "@/components/shop/use-basket";
import { useIsOnline } from "@/lib/connectivity";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useSignedIn } from "@/lib/session";
import { useToast } from "@/lib/toast";

/*
 * Check-out (C-shop-orders; MobileFamilyShopOrders frames 1 to 3). The basket is device state
 * (`useBasket`); every price, discount, VAT and total is the order quote's answer
 * (`useOrderQuote`), never added up here. "Place order" writes the order through `useCreateOrder`
 * with a request key kept for the same items only when the server did not answer
 * (`checkout-attempt.ts`), so a repeated press can never place the order twice. Once placed the
 * basket is emptied and the screen says so; paying is the existing pay sheet (`/pay-split`), opened
 * by the same pay action the order page uses.
 *
 * Gap: the server has no collection points yet, so none are offered (the section stays hidden) and
 * the choice is not sent. The shop is gated until the family catalogue read exists, so the basket
 * that arrives here is empty until then and the empty basket shows.
 */
export default function CheckoutRoute() {
  const { t } = useI18n();
  const router = useRouter();
  const { toast } = useToast();
  const online = useIsOnline();
  const { me } = useSignedIn();
  const userId = me.user.id;
  const basket = useBasket(userId);
  const draft = useMemo(() => toDraft(userId, basket.lines), [userId, basket.lines]);
  const quote = useOrderQuote(draft);
  const create = useCreateOrder();
  // One press at a time: `create.isPending` is stale between two quick presses.
  const inFlight = useRef(false);
  const [placed, setPlaced] = useState<OrderView | null>(null);
  const live = useOrder(placed?.id ?? null);
  const answer = quote.data;
  // The quote answers its lines in the order of the draft; a stale answer is not matched by position.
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
  const issuer = answer?.issuer ?? null;
  const soldBy = issuer
    ? issuer.vatNumberMasked
      ? t("mobile.orders.detail.soldByVat", {
          name: issuer.legalName,
          number: issuer.vatNumberMasked,
        })
      : t("mobile.orders.detail.soldBy", { name: issuer.legalName })
    : null;

  const place = async () => {
    if (!draft || create.isPending || inFlight.current) return;
    inFlight.current = true;
    const next = attemptFor(
      checkoutAttemptStore.current,
      checkoutBody(draft.lines),
      newIdempotencyKey,
    );
    checkoutAttemptStore.current = next;
    try {
      const order = await create.mutateAsync({ ...draft, submit: true, idempotencyKey: next.key });
      checkoutAttemptStore.current = afterOutcome(next, "placed");
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      for (const l of basket.lines) basket.remove(l.key);
      setPlaced(order);
    } catch (e) {
      // A 4xx answer is final; no answer (no connection, a timeout, a 5xx) means the order may exist: keep the key.
      checkoutAttemptStore.current = afterOutcome(next, outcomeOfError(e));
      toastFailure(toast, t("mobile.checkout.failed"), e);
    } finally {
      inFlight.current = false;
    }
  };

  const order = live.data ?? placed;
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.shop.checkout"), headerLargeTitle: true }} />
      <ShopModuleGate>
        {order ? (
          <CheckoutPlaced
            number={order.number}
            total={order.total}
            state={
              order.status === "pending_payment"
                ? "waiting"
                : order.status === "paid" ||
                    order.status === "fulfilled" ||
                    order.status === "completed"
                  ? "paid"
                  : "other"
            }
            statusLabel={t(ORDER_STATUS[order.status].labelKey)}
            hasPay={order.can.pay}
            payAction={<OrderPayAction order={order} />}
            onViewOrder={() =>
              router.replace({ pathname: "/orders/[id]", params: { id: order.id } })
            }
            onBrowse={() => router.replace("/shop")}
          />
        ) : (
          <CheckoutView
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
            soldBy={soldBy}
            collectionPoints={[]}
            collectionId={null}
            onCollection={() => undefined}
            placing={create.isPending}
            online={online}
            onPlace={() => void place()}
            onRetry={() => void quote.refetch()}
            onBrowse={() => router.replace("/shop")}
            onRefresh={() => (draft ? quote.refetch() : Promise.resolve())}
          />
        )}
      </ShopModuleGate>
    </>
  );
}
