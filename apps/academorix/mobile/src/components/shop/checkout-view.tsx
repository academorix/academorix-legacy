/*
 * CheckoutView (C-shop-orders, MobileFamilyShopOrders frame 1): the last look before an order is
 * placed. The items with their pictures, where it is collected (when the server offers collection
 * points), the totals and who sells it, and one accent action, "Place order". Paying is the next
 * step: the pay sheet opens from the placed screen (`CheckoutPlaced`), unchanged.
 *
 * Money: every amount is the order quote's answer (integer minor units through `formatMoney`),
 * plain text, never animated. The device only knows which items and how many; it never adds a price
 * up. "Place order" stays off while the quote is loading, failed or lists problems, while the order
 * is being placed and while the phone is offline (the reason is read as the hint and shown). The
 * Pay lockup closes the screen once. A tone pool opens it and the blocks arrive in order.
 * Props only: the route holds the basket, the quote and the write.
 */
import { formatMoney } from "@academorix/domain";
import { Button } from "heroui-native";
import { TriangleAlert } from "lucide-react-native";
import { Fragment } from "react";
import { Text, View } from "react-native";

import { KeyValue, RowDivider } from "@/src/components/commerce/rows";
import { Callout } from "@/src/components/safety/callout";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { MediaStage } from "@/src/components/ui/media-stage";
import { heroPressAnimation } from "@/src/components/ui/press";
import { ProductLockup } from "@/src/components/ui/product-lockup";
import { Rise } from "@/src/components/ui/rise";
import { Screen } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useReducedMotion } from "@/src/components/motion/motion";

import {
  EmptyBasket,
  type BasketLineView,
  type BasketPricing,
  type BasketTotalsView,
} from "./basket-view";
import { CheckoutCollection, type CollectionPointView } from "./checkout-collection";

export interface CheckoutViewProps {
  lines: readonly BasketLineView[];
  totals: BasketTotalsView | null;
  pricing: BasketPricing;
  /** Quote problems that block placing the order, in the server's words. */
  problems: readonly string[];
  /** The quote is being refreshed after a change (totals shown are the last ones). */
  refreshing?: boolean;
  /** "Sold by {legal name}" in the issuer's words (with the masked VAT number when there is one). */
  soldBy: string | null;
  /** Collection points the server offers; empty = the section is not shown. */
  collectionPoints: readonly CollectionPointView[];
  collectionId: string | null;
  onCollection: (id: string) => void;
  /** The order is being placed. */
  placing: boolean;
  online: boolean;
  onPlace: () => void;
  onRetry: () => void;
  onBrowse: () => void;
  onRefresh?: () => Promise<unknown>;
}

export function CheckoutView({
  lines,
  totals,
  pricing,
  problems,
  refreshing = false,
  soldBy,
  collectionPoints,
  collectionId,
  onCollection,
  placing,
  online,
  onPlace,
  onRetry,
  onBrowse,
  onRefresh,
}: CheckoutViewProps) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  if (lines.length === 0) return <EmptyBasket onBrowse={onBrowse} />;
  const needsPoint = collectionPoints.length > 0 && collectionId === null;
  const blocked =
    pricing !== "ready" ||
    totals === null ||
    problems.length > 0 ||
    refreshing ||
    !online ||
    needsPoint ||
    placing;
  const reason = !online
    ? t("mobile.checkout.offline")
    : pricing === "loading" || refreshing || (pricing === "ready" && totals === null)
      ? t("mobile.shop.checkoutWaiting")
      : pricing === "error"
        ? t("mobile.shop.pricingFailed")
        : problems.length > 0
          ? t("mobile.shop.checkoutBlocked")
          : needsPoint
            ? t("mobile.checkout.chooseCollection")
            : undefined;
  return (
    <Screen testID="checkout" {...(onRefresh ? { onRefresh } : {})}>
      <ToneGlow testID="checkout.glow" height={260} />
      {problems.length > 0 ? (
        <Rise index={0}>
          <Callout
            tone="warning"
            icon={TriangleAlert}
            title={t("mobile.shop.problemsTitle")}
            testID="checkout.problems"
          >
            {problems.join(" ")}
          </Callout>
        </Rise>
      ) : null}
      <Rise index={1}>
        <Section title={t("mobile.shop.yourItems")}>
          <Card className="p-0">
            {lines.map((l, i) => (
              <Fragment key={l.key}>
                {i > 0 ? <RowDivider /> : null}
                <CheckoutLineRow line={l} />
              </Fragment>
            ))}
          </Card>
        </Section>
      </Rise>
      {collectionPoints.length > 0 ? (
        <Rise index={2}>
          <CheckoutCollection
            points={collectionPoints}
            selectedId={collectionId}
            onSelect={onCollection}
          />
        </Rise>
      ) : null}
      <Rise index={3}>
        <Card className="gap-2">
          {pricing === "error" ? (
            <View className="gap-2" testID="checkout.pricingError">
              <Text className="font-body text-sm text-foreground">
                {t("mobile.shop.pricingFailed")}
              </Text>
              <Button
                testID="checkout.retry"
                size="sm"
                variant="secondary"
                accessibilityLabel={t("mobile.shop.retryA11y")}
                onPress={onRetry}
              >
                <Button.Label className="font-body-semibold">{t("mobile.shop.retry")}</Button.Label>
              </Button>
            </View>
          ) : totals ? (
            <>
              <KeyValue label={t("mobile.shop.subtotal")} value={formatMoney(totals.subtotal)} />
              {totals.discount.amountMinor > 0 ? (
                <KeyValue
                  label={t("mobile.shop.discount")}
                  value={`-${formatMoney(totals.discount)}`}
                  tone="success"
                />
              ) : null}
              {totals.tax.amountMinor > 0 ? (
                <KeyValue label={t("mobile.shop.vat")} value={formatMoney(totals.tax)} />
              ) : null}
              <RowDivider />
              <View testID="checkout.total">
                <KeyValue label={t("mobile.shop.total")} value={formatMoney(totals.total)} strong />
              </View>
              {refreshing ? (
                <Text className="font-body text-xs text-muted">{t("mobile.shop.updating")}</Text>
              ) : null}
              {soldBy ? (
                <Text testID="checkout.soldBy" className="pt-1 font-body text-xs text-muted">
                  {soldBy}
                </Text>
              ) : null}
            </>
          ) : (
            <Text testID="checkout.pricing" className="font-body text-sm text-muted">
              {t("mobile.shop.pricing")}
            </Text>
          )}
        </Card>
      </Rise>
      <Rise index={4} className="gap-3">
        <Button
          testID="checkout.place"
          size="md"
          variant="primary"
          animation={heroPressAnimation(reduced)}
          isDisabled={blocked}
          accessibilityLabel={
            totals
              ? t("mobile.checkout.placeA11y", { total: formatMoney(totals.total) })
              : t("mobile.checkout.place")
          }
          accessibilityHint={reason}
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            onPlace();
          }}
        >
          {placing ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {placing ? t("mobile.checkout.placing") : t("mobile.checkout.place")}
          </Button.Label>
        </Button>
        {reason ? (
          <Text testID="checkout.reason" className="px-1 font-body text-xs text-muted">
            {reason}
          </Text>
        ) : (
          <Text className="px-1 font-body text-xs text-muted">{t("mobile.checkout.payNext")}</Text>
        )}
        <ProductLockup product="pay" testID="checkout.lockup" />
      </Rise>
    </Screen>
  );
}

/** One line: the picture on a stage, name, size and child, how many, and what the quote says. */
function CheckoutLineRow({ line }: { line: BasketLineView }) {
  const { t } = useI18n();
  const meta = [
    line.variant ? t("mobile.shop.sizeValue", { size: line.variant }) : null,
    line.athleteName,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <View testID={`checkout.line.${line.key}`} className="flex-row gap-3 p-4">
      <View className="w-16">
        <MediaStage
          ratio="1:1"
          rounded
          label={line.picture?.label ?? t("mobile.shop.pictureOf", { name: line.name })}
          uri={line.picture?.uri}
          programme={line.programme}
        />
      </View>
      <View className="min-w-0 flex-1 gap-0.5">
        <Text numberOfLines={2} className="font-body-semibold text-base text-foreground">
          {line.name}
        </Text>
        {meta ? (
          <Text numberOfLines={1} className="font-body text-sm text-muted">
            {meta}
          </Text>
        ) : null}
        <Text className="font-body text-sm text-muted">
          {line.unit && line.quantity !== 1
            ? `${line.quantity} × ${formatMoney(line.unit)}`
            : t("mobile.checkout.quantity", { count: line.quantity })}
        </Text>
      </View>
      {line.total ? (
        <Text
          testID={`checkout.lineTotal.${line.key}`}
          className="font-heading-semibold text-base text-foreground"
          style={{ fontVariant: ["tabular-nums"] }}
        >
          {formatMoney(line.total)}
        </Text>
      ) : null}
    </View>
  );
}
