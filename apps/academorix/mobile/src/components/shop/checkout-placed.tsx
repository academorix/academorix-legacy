/*
 * CheckoutPlaced (C-shop-orders, MobileFamilyShopOrders frame 3): the order exists. A success tick,
 * the order number, what is next, and the way on: pay (the existing pay sheet, handed in as
 * `payAction`) or open the order. Waiting for payment and paid are both said in words.
 *
 * Money: the total is the server's answer, `formatMoney` plain text, never animated. One accent
 * action: the pay action when there is one, else "View order". The Pay lockup closes the screen
 * once. Props only: the route reads the order and builds the pay action.
 */
import type { Money } from "@academorix/domain";
import { formatMoney } from "@academorix/domain";
import { Button } from "heroui-native";
import type { ReactNode } from "react";
import { View } from "react-native";

import { KeyValue } from "@/src/components/commerce/rows";
import { ProductLockup } from "@/src/components/ui/product-lockup";
import { Rise } from "@/src/components/ui/rise";
import { Screen } from "@/src/components/ui/screen";
import { Card } from "@/src/components/ui/section";
import { SuccessTick } from "@/src/components/ui/success-tick";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { DisplayNum, Eyebrow } from "@/src/components/ui/typography";
import { useI18n } from "@/src/components/i18n/i18n";

export interface CheckoutPlacedProps {
  number: string;
  total: Money;
  /** Waiting for the payer to pay, already paid, or anything else (cancelled, refunded: `statusLabel`). */
  state: "waiting" | "paid" | "other";
  /** The order's own status word, shown when `state` is "other". */
  statusLabel?: string;
  /** The pay action (the existing pay sheet button), when the payer can still pay. */
  payAction: ReactNode;
  /** True when `payAction` is the accent action: then "View order" is a quiet button. */
  hasPay: boolean;
  onViewOrder: () => void;
  onBrowse: () => void;
}

export function CheckoutPlaced({
  number,
  total,
  state,
  statusLabel,
  payAction,
  hasPay,
  onViewOrder,
  onBrowse,
}: CheckoutPlacedProps) {
  const { t } = useI18n();
  return (
    <Screen testID="checkout.placed">
      <ToneGlow testID="checkout.placed.glow" height={260} />
      <Rise index={0} className="items-center gap-3 pt-4">
        {/* A cancelled or refunded order is not "placed": no tick and no placed title, its own status word. */}
        {state !== "other" ? (
          <SuccessTick
            size={72}
            label={t("mobile.checkout.placed.title")}
            testID="checkout.placed.tick"
          />
        ) : null}
        <View className="items-center gap-1" accessibilityRole="header">
          <Eyebrow>
            {state === "other"
              ? (statusLabel ?? t("mobile.checkout.placed.view"))
              : t("mobile.checkout.placed.title")}
          </Eyebrow>
          <DisplayNum testID="checkout.placed.number" className="text-4xl leading-[40px]">
            {number}
          </DisplayNum>
        </View>
      </Rise>
      <Rise index={1}>
        <Card className="gap-2">
          <KeyValue label={t("mobile.shop.total")} value={formatMoney(total)} strong />
          {state === "other" && !statusLabel ? null : (
            <KeyValue
              label={t("mobile.checkout.placed.state")}
              value={
                state === "paid"
                  ? t("mobile.checkout.placed.paid")
                  : state === "waiting"
                    ? t("mobile.checkout.placed.waiting")
                    : (statusLabel ?? "")
              }
            />
          )}
        </Card>
      </Rise>
      <Rise index={2} className="gap-3">
        {payAction}
        <Button
          testID="checkout.placed.view"
          size="lg"
          variant={hasPay ? "secondary" : "primary"}
          onPress={onViewOrder}
          accessibilityLabel={t("mobile.checkout.placed.viewA11y", { number })}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.checkout.placed.view")}
          </Button.Label>
        </Button>
        <Button
          testID="checkout.placed.browse"
          size="lg"
          variant="ghost"
          onPress={onBrowse}
          accessibilityLabel={t("mobile.checkout.placed.browse")}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.checkout.placed.browse")}
          </Button.Label>
        </Button>
        <ProductLockup product="pay" testID="checkout.placed.lockup" />
      </Rise>
    </Screen>
  );
}
