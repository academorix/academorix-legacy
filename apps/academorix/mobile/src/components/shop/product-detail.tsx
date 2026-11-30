/*
 * ProductDetail (C-shop, MobileFamilyShop frames 3 and 10 to 12): one product. The picture
 * carousel on stages, the name, the price (integer money, never animated), the size chips with a
 * sold-out size shown as such (a word and a disabled chip, not only a colour), who it is for when
 * the family has more than one child, the description and the return window, and the one accent
 * action: add to basket. Sold out entirely replaces the action with a plain statement.
 * Props only: the caller owns the product and what "add" does; `inBasket` is the visible change
 * after an add (the caller's basket count), so the haptic always confirms something on screen.
 */
import { Button } from "heroui-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { ChoiceChip, ChoiceGroup } from "@/src/components/commerce/choice-chip";
import { Pill } from "@/src/components/ui/pill";
import { heroPressAnimation } from "@/src/components/ui/press";
import { ProductLockup } from "@/src/components/ui/product-lockup";
import { Rise } from "@/src/components/ui/rise";
import { Screen } from "@/src/components/ui/screen";
import { Body, DisplayNum } from "@/src/components/ui/typography";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useReducedMotion } from "@/src/components/motion/motion";
import { usePriceText } from "@/src/functions/price.function";

import { PictureCarousel } from "./picture-carousel";
import type { ShopChild, ShopProductDetail } from "./types";

export interface ProductDetailProps {
  product: ShopProductDetail;
  /** The family's children the item can be for; one or none = nothing to choose. */
  forChildren?: readonly ShopChild[];
  /** How many of this product (any size) are already in the basket. */
  inBasket: number;
  /** `false`: nothing was added (no signed-in user yet), so no confirmation is given. */
  onAdd: (choice: { size: string | null; childId: string | null }) => boolean | void;
  onRefresh?: () => Promise<unknown>;
}

export function ProductDetail({
  product,
  forChildren = [],
  inBasket,
  onAdd,
  onRefresh,
}: ProductDetailProps) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const priceText = usePriceText();
  const [size, setSize] = useState<string | null>(null);
  const [childId, setChildId] = useState<string | null>(null);
  const needsSize = product.sizes.length > 0;
  const askChild = forChildren.length > 1;
  // A choice made before a refresh is checked against the product as it is now: a size that sold out
  // or a child no longer listed is not a choice any more.
  const sizeChoice =
    size !== null && product.sizes.some((s) => s.label === size && s.available) ? size : null;
  const childChoice =
    childId !== null && forChildren.some((k) => k.id === childId) ? childId : null;
  const child = askChild ? childChoice : (forChildren[0]?.id ?? null);
  const missing =
    needsSize && sizeChoice === null ? "size" : askChild && child === null ? "child" : null;
  const price = priceText(product.price);
  return (
    <Screen testID="shop.product" {...(onRefresh ? { onRefresh } : {})}>
      <Rise index={0}>
        <PictureCarousel
          pictures={product.pictures}
          fallbackLabel={product.name}
          programme={product.programme}
        />
      </Rise>
      <Rise index={1} className="gap-1">
        <Text
          accessibilityRole="header"
          testID="shop.product.name"
          className="font-heading-semibold text-2xl text-foreground"
        >
          {product.name}
        </Text>
        <DisplayNum testID="shop.product.price" className="text-3xl">
          {price}
        </DisplayNum>
        {product.soldOut ? (
          <View className="flex-row pt-1">
            <Pill label={t("mobile.shop.soldOut")} tone="warning" />
          </View>
        ) : null}
      </Rise>
      {!product.soldOut ? (
        <Rise index={2} className="gap-5">
          {needsSize ? (
            <ChoiceGroup label={t("mobile.shop.size")}>
              {product.sizes.map((s) => (
                <ChoiceChip
                  key={s.label}
                  testID={`shop.product.size.${s.label}`}
                  label={s.available ? s.label : t("mobile.shop.sizeSoldOut", { size: s.label })}
                  selected={sizeChoice === s.label}
                  disabled={!s.available}
                  disabledReason={t("mobile.shop.sizeSoldOutHint")}
                  onPress={() => setSize(s.label)}
                />
              ))}
            </ChoiceGroup>
          ) : null}
          {askChild ? (
            <ChoiceGroup label={t("mobile.shop.forWho")}>
              {forChildren.map((k) => (
                <ChoiceChip
                  key={k.id}
                  testID={`shop.product.child.${k.id}`}
                  label={k.name}
                  selected={childChoice === k.id}
                  onPress={() => setChildId(k.id)}
                />
              ))}
            </ChoiceGroup>
          ) : null}
        </Rise>
      ) : null}
      <Rise index={3} className="gap-2">
        {product.description ? <Body className="text-base">{product.description}</Body> : null}
        <Text className="font-body text-sm text-muted">
          {product.returnWindowDays === null
            ? t("mobile.shop.notReturnable")
            : t("mobile.shop.returnWindow", { days: product.returnWindowDays })}
        </Text>
      </Rise>
      <Rise index={4} className="gap-3">
        {product.soldOut ? (
          <Text testID="shop.product.soldOutNote" className="font-body text-sm text-muted">
            {t("mobile.shop.soldOutNote")}
          </Text>
        ) : (
          <>
            <Button
              testID="shop.product.add"
              size="md"
              variant="primary"
              animation={heroPressAnimation(reduced)}
              isDisabled={missing !== null}
              accessibilityLabel={t("mobile.shop.addA11y", { name: product.name, price })}
              accessibilityHint={
                missing === "size"
                  ? t("mobile.shop.chooseSizeHint")
                  : missing === "child"
                    ? t("mobile.shop.chooseChildHint")
                    : undefined
              }
              onPress={() => {
                if (onAdd({ size: sizeChoice, childId: child }) === false) return;
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              }}
            >
              <Button.Label className="font-body-semibold">{t("mobile.shop.add")}</Button.Label>
            </Button>
            {missing === "size" ? (
              <Text className="font-body text-xs text-muted">
                {t("mobile.shop.chooseSizeHint")}
              </Text>
            ) : missing === "child" ? (
              <Text className="font-body text-xs text-muted">
                {t("mobile.shop.chooseChildHint")}
              </Text>
            ) : null}
            {inBasket > 0 ? (
              <Text
                testID="shop.product.inBasket"
                className="font-body-medium text-sm text-success"
              >
                {t("mobile.shop.inBasket", { count: inBasket })}
              </Text>
            ) : null}
          </>
        )}
      </Rise>
      <ProductLockup product="shop" testID="shop.product.lockup" />
    </Screen>
  );
}
