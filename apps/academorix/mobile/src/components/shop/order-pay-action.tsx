/*
 * The pay action of one order (C-shop-orders): the order page and the "placed" screen of the
 * check-out show the same thing, so it lives here once. Nothing about paying changed: the server's
 * `can.pay` decides whether the payer sees it, the pay sheet (`/pay-split`, a formSheet route)
 * takes the card and / or wallet credit, and without card payments and usable credit here the
 * family is told to pay the academy directly. Money is `formatMoney` plain text, never animated.
 */
import type { OrderView } from "@academorix/api";
import { useWallet } from "@academorix/api/react";
import { formatMoney, type Money } from "@academorix/domain";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { Text } from "react-native";

import { PayOfflineNote } from "@/src/components/commerce/pay-offline-note";
import { heroPressAnimation } from "@/src/components/ui/press";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useReducedMotion } from "@/src/components/motion/motion";
import { useRouteOn } from "@/src/functions/modules.function";
import { useCardPayments } from "@/src/components/stripe-provider/stripe-provider";

/** "Pay …" (the one accent action), or why there is none: not the payer, or the academy is paid directly. */
export function OrderPayAction({ order: o }: { order: OrderView }) {
  const { t } = useI18n();
  const toPay = o.status === "pending_payment";
  const due = o.invoice && toPay ? o.invoice.amountDue : o.total;
  // The pay sheet takes a card (Stripe) and / or wallet credit: with no card payments and no
  // usable credit here, no Pay button — the family pays the academy directly.
  const cardsReady = useCardPayments().state === "ready";
  const walletOn = useRouteOn("/wallet");
  if (o.can.pay) {
    if (cardsReady) return <PayButton orderId={o.id} due={due} />;
    if (walletOn) return <WalletPayOrOffline orderId={o.id} due={due} />;
    return <PayOfflineNote what="order" />;
  }
  if (toPay) {
    return (
      <Text testID="order.onlyPayer" className="font-body text-sm text-muted">
        {t("mobile.orders.detail.onlyPayer", { name: o.payer.name })}
      </Text>
    );
  }
  return null;
}

/** "Pay …" — opens the pay sheet (card and / or wallet credit). */
function PayButton({ orderId, due }: { orderId: OrderView["id"]; due: Money }) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  return (
    <Button
      testID="order.pay"
      size="lg"
      animation={heroPressAnimation(reduced)}
      onPress={() => {
        // A selection tick: the pay sheet opens, nothing is confirmed yet (no confirmation-style buzz).
        void Haptics.selectionAsync();
        router.push({ pathname: "/pay-split", params: { orderId } });
      }}
      accessibilityLabel={t("mobile.orders.detail.payAmount", { amount: formatMoney(due) })}
    >
      <Button.Label className="font-body-semibold">
        {t("mobile.orders.detail.payAmount", { amount: formatMoney(due) })}
      </Button.Label>
    </Button>
  );
}

/** No card payments: "Pay …" only with usable wallet credit, else how to pay the academy. */
function WalletPayOrOffline({ orderId, due }: { orderId: OrderView["id"]; due: Money }) {
  const usable = useWallet().data?.usable;
  return usable && usable.amountMinor > 0 ? (
    <PayButton orderId={orderId} due={due} />
  ) : (
    <PayOfflineNote what="order" />
  );
}
